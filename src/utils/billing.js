import { apiRequest } from "../api";

// Plans and prices (works logged out, for the landing page).
export function getPlans() {
  return apiRequest("/billing/plans");
}

// { enabled, freeAvailable, credits, passExpiresAt } or { enabled: false }.
export function getBillingStatus() {
  return apiRequest("/billing/status");
}

// Uses the pass, the free application or one credit for a new application.
export function startApplication() {
  return apiRequest("/billing/start");
}

// Sends the browser to Stripe's secure checkout page.
export async function startCheckout(plan) {
  const { url } = await apiRequest("/billing/checkout", { plan });
  window.location.assign(url);
}

export function confirmPayment(sessionId) {
  return apiRequest("/billing/confirm", { sessionId });
}

export function passDaysLeft(passExpiresAt) {
  if (!passExpiresAt) return 0;
  return Math.max(0, Math.ceil((new Date(passExpiresAt) - Date.now()) / 864e5));
}

// Short label for the top bar, e.g. "1 free application" or "Pass: 12 days".
export function balanceLabel(billing) {
  if (!billing?.enabled) return "";
  const days = passDaysLeft(billing.passExpiresAt);
  if (days > 365) return "Unlimited access";
  if (days) return `Pass: ${days} day${days === 1 ? "" : "s"} left`;
  const total = billing.credits + (billing.freeAvailable ? 1 : 0);
  if (billing.freeAvailable && !billing.credits) return "1 free application";
  if (!total) return "Get more applications";
  return `${total} application${total === 1 ? "" : "s"} left`;
}
