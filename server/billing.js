// Payments with Stripe: one free application per account, then credit packs
// or a 30-day pass. Everything here is off unless ENABLE_PAYMENTS=true, and
// stays off (with an error in the log) if a required setting is missing.

const express = require("express");
const { createClient } = require("@supabase/supabase-js");

// Plans sold. Prices live in Stripe (one Price per plan); change them there.
const PLANS = {
  pack3: {
    name: "3 Applications",
    credits: 3,
    days: 0,
    priceEnv: "STRIPE_PRICE_PACK3",
    blurb: "For a few targeted applications.",
  },
  pack10: {
    name: "10 Applications",
    credits: 10,
    days: 0,
    priceEnv: "STRIPE_PRICE_PACK10",
    blurb: "Best value per application.",
  },
  pass30: {
    name: "30-Day Pass",
    credits: 0,
    days: 30,
    priceEnv: "STRIPE_PRICE_PASS30",
    blurb: "Unlimited applications for 30 days.",
    featured: true,
  },
};
const PLAN_ORDER = ["pack3", "pack10", "pass30"];

// AI requests allowed per application (analysis, rewrite, cover letters,
// interview prep, and redoing them a few times). Stops one unlock from being
// reused for many different jobs.
const MAX_AI_REQUESTS_PER_APPLICATION = Number(
  process.env.MAX_AI_REQUESTS_PER_APPLICATION || 40,
);

const REQUIRED = [
  "STRIPE_SECRET_KEY",
  "SUPABASE_SECRET_KEY",
  ...PLAN_ORDER.map((id) => PLANS[id].priceEnv),
];

function setupBilling() {
  if (process.env.ENABLE_PAYMENTS !== "true") {
    return { enabled: false };
  }

  const missing = REQUIRED.filter((name) => !process.env[name]);
  if (missing.length) {
    console.error(
      `Payments are turned on but these settings are missing, so payments stay OFF: ${missing.join(", ")}`,
    );
    return { enabled: false };
  }

  const Stripe = require("stripe");
  const stripeOptions = {};
  // Only for local tests against a fake Stripe server.
  if (process.env.STRIPE_API_HOST) {
    const url = new URL(process.env.STRIPE_API_HOST);
    stripeOptions.host = url.hostname;
    stripeOptions.port = url.port;
    stripeOptions.protocol = url.protocol.replace(":", "");
  }

  return {
    enabled: true,
    stripe: new Stripe(process.env.STRIPE_SECRET_KEY, stripeOptions),
    // Server-only key: can change balances. Never sent to the browser.
    admin: createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || "",
  };
}

const billing = setupBilling();

function paymentRequired(res, message) {
  return res.status(402).json({
    code: "payment_required",
    error:
      message ||
      "You've used your free application. Choose a plan to keep going.",
  });
}

function formatMoney(amount, currency) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: (currency || "usd").toUpperCase(),
  }).format(amount / 100);
}

function billingUnavailable() {
  return Object.assign(
    new Error("Billing is temporarily unavailable. Please try again."),
    { status: 503, expose: true },
  );
}

let plansCache = { at: 0, plans: null };

async function loadPlans() {
  if (plansCache.plans && Date.now() - plansCache.at < 10 * 60 * 1000) {
    return plansCache.plans;
  }

  const plans = await Promise.all(
    PLAN_ORDER.map(async (id) => {
      const plan = PLANS[id];
      const price = await billing.stripe.prices.retrieve(process.env[plan.priceEnv]);
      return {
        id,
        name: plan.name,
        blurb: plan.blurb,
        credits: plan.credits,
        days: plan.days,
        featured: Boolean(plan.featured),
        amount: price.unit_amount,
        currency: price.currency,
        price: formatMoney(price.unit_amount, price.currency),
        perApplication: plan.credits
          ? formatMoney(Math.round(price.unit_amount / plan.credits), price.currency)
          : "",
      };
    }),
  );

  plansCache = { at: Date.now(), plans };
  return plans;
}

async function rpc(name, args) {
  const { data, error } = await billing.admin.rpc(name, args);
  if (error) {
    console.error(`Billing database error (${name}):`, error.message);
    throw billingUnavailable();
  }
  return data;
}

async function getBalance(userId) {
  const { data, error } = await billing.admin
    .from("billing_accounts")
    .select("credits, free_used, pass_expires_at")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    console.error("Billing database error (balance):", error.message);
    throw billingUnavailable();
  }

  const passExpiresAt = data?.pass_expires_at || null;
  return {
    enabled: true,
    freeAvailable: !data?.free_used,
    credits: data?.credits || 0,
    passExpiresAt:
      passExpiresAt && new Date(passExpiresAt) > new Date() ? passExpiresAt : null,
  };
}

// Adds a paid checkout session to the user's balance (once per session).
async function grantSession(session) {
  // "no_payment_required": a 100%-off promo code (free accounts you give out).
  const settled =
    session.status === "complete" &&
    (session.payment_status === "paid" ||
      session.payment_status === "no_payment_required");
  if (!settled) return { granted: false, paid: false };

  const userId = session.client_reference_id || session.metadata?.userId;
  const planId = session.metadata?.plan;
  const plan = PLANS[planId];

  if (!userId || !plan) {
    console.error("Stripe session is missing its user or plan:", session.id);
    return { granted: false, paid: true };
  }

  const granted = await rpc("grant_purchase", {
    p_session: session.id,
    p_user: userId,
    p_plan: planId,
    p_credits: plan.credits,
    p_days: plan.days,
    p_amount: session.amount_total ?? null,
    p_currency: session.currency ?? null,
  });

  return { granted: Boolean(granted), paid: true, plan: planId, userId };
}

// AI steps of an application need the application to be unlocked.
async function requireUnlock(req, res, next) {
  if (!billing.enabled) return next();

  const unlockId = String(req.body?.unlockId || "");
  if (!/^[0-9a-f-]{36}$/i.test(unlockId)) {
    return paymentRequired(res);
  }

  try {
    const ok = await rpc("use_application", {
      p_user: req.user.id,
      p_unlock: unlockId,
      p_max_uses: MAX_AI_REQUESTS_PER_APPLICATION,
    });

    if (!ok) {
      return res.status(403).json({
        code: "application_limit",
        error:
          "This application has reached its limit. Start a new application to keep going.",
      });
    }

    next();
  } catch (error) {
    next(error);
  }
}

function registerBillingRoutes(app, { requireUser, clientUrls }) {
  const formFields = require("multer")().none();

  // Stripe tells us about completed payments here. Needs the raw body.
  if (billing.enabled && billing.webhookSecret) {
    app.post("/webhook", express.raw({ type: "application/json" }), async (req, res) => {
      let event;

      try {
        event = billing.stripe.webhooks.constructEvent(
          req.body,
          req.headers["stripe-signature"],
          billing.webhookSecret,
        );
      } catch (error) {
        console.error("Stripe webhook signature check failed:", error.message);
        return res.status(400).send("Webhook signature verification failed.");
      }

      try {
        if (
          event.type === "checkout.session.completed" ||
          event.type === "checkout.session.async_payment_succeeded"
        ) {
          const result = await grantSession(event.data.object);
          if (result.granted) {
            console.log(`Payment added: ${result.plan} for user ${result.userId}`);
          }
        }
        res.json({ received: true });
      } catch (error) {
        console.error("Stripe webhook error:", error.message);
        // Stripe retries on errors.
        res.status(500).json({ error: "Webhook handling failed." });
      }
    });
  }

  // Plans and prices (public: shown on the landing page too).
  app.post("/billing/plans", async (req, res) => {
    if (!billing.enabled) return res.json({ enabled: false, plans: [] });

    try {
      res.json({ enabled: true, plans: await loadPlans() });
    } catch (error) {
      console.error("Couldn't load prices from Stripe. Check the STRIPE_PRICE_* settings:", error.message);
      throw billingUnavailable();
    }
  });

  app.post("/billing/status", requireUser, async (req, res) => {
    if (!billing.enabled) return res.json({ enabled: false });
    res.json(await getBalance(req.user.id));
  });

  // Uses a pass, the free application, or one credit for a new application.
  app.post("/billing/start", requireUser, async (req, res) => {
    if (!billing.enabled) return res.json({ enabled: false, unlockId: null });

    const unlock = await rpc("start_application", { p_user: req.user.id });
    if (!unlock) return paymentRequired(res);

    // The application is already unlocked; don't lose it if the balance
    // can't be read right now.
    const balance = await getBalance(req.user.id).catch(() => null);
    res.json({
      enabled: true,
      unlockId: unlock.unlockId,
      source: unlock.source,
      balance,
    });
  });

  app.post("/billing/checkout", requireUser, formFields, async (req, res) => {
    if (!billing.enabled) {
      return res.status(400).json({ error: "Payments aren't available yet." });
    }

    const planId = String(req.body?.plan || "");
    const plan = PLANS[planId];
    if (!plan) return res.status(400).json({ error: "Please choose a plan." });

    const base = clientUrls[0];
    const session = await billing.stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [{ price: process.env[plan.priceEnv], quantity: 1 }],
      client_reference_id: req.user.id,
      customer_email: req.user.email || undefined,
      metadata: { userId: req.user.id, plan: planId },
      allow_promotion_codes: true,
      success_url: `${base}/?payment=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${base}/?payment=cancelled`,
    });

    res.json({ url: session.url });
  });

  // Called when the user comes back from Stripe, so credits show up right
  // away even if the webhook is slow or not set up.
  app.post("/billing/confirm", requireUser, formFields, async (req, res) => {
    if (!billing.enabled) return res.json({ enabled: false });

    const sessionId = String(req.body?.sessionId || "");
    if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) {
      return res.status(400).json({ error: "That payment link isn't valid." });
    }

    let session;
    try {
      session = await billing.stripe.checkout.sessions.retrieve(sessionId);
    } catch {
      return res.status(400).json({ error: "We couldn't find that payment." });
    }

    if (session.client_reference_id !== req.user.id) {
      return res.status(403).json({ error: "That payment belongs to another account." });
    }

    const result = await grantSession(session);
    res.json({
      paid: result.paid,
      plan: PLANS[session.metadata?.plan]?.name || "",
      balance: await getBalance(req.user.id),
    });
  });
}

module.exports = {
  billingEnabled: billing.enabled,
  requireUnlock,
  registerBillingRoutes,
};
