import { useEffect, useState } from "react";
import PlanCards from "./PlanCards";
import { getPlans, passDaysLeft, startCheckout } from "../utils/billing";

function balanceText(billing) {
  const days = passDaysLeft(billing?.passExpiresAt);
  if (days > 365) {
    return "You have unlimited access. Start as many applications as you like.";
  }
  if (days) {
    const until = new Date(billing.passExpiresAt).toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
    });
    return `Your 30-Day Pass is active until ${until} (${days} day${
      days === 1 ? "" : "s"
    } left). Start as many applications as you like.`;
  }
  const parts = [];
  if (billing?.freeAvailable) parts.push("1 free application");
  if (billing?.credits) {
    parts.push(`${billing.credits} paid application${billing.credits === 1 ? "" : "s"}`);
  }
  return parts.length
    ? `You have ${parts.join(" and ")} left.`
    : "You don't have any applications left.";
}

function hasBalance(billing) {
  return Boolean(
    billing?.freeAvailable || billing?.credits || passDaysLeft(billing?.passExpiresAt),
  );
}

function Plans({ billing, notice, onContinue, continueLabel }) {
  const [plans, setPlans] = useState(null);
  const [busyPlan, setBusyPlan] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getPlans()
      .then((data) => !cancelled && setPlans(data.plans || []))
      .catch((loadError) => !cancelled && setError(loadError.message));
    return () => {
      cancelled = true;
    };
  }, []);

  async function buy(planId) {
    setBusyPlan(planId);
    setError("");
    try {
      await startCheckout(planId);
    } catch (checkoutError) {
      setError(checkoutError.message);
      setBusyPlan("");
    }
  }

  return (
    <section className="plans-page">
      <div className="step-page-header">
        <p className="step-kicker">Plans</p>
        <h2>Keep Your Job Search Going</h2>
        <p>
          Each application includes the ATS analysis, an optimized resume, a
          cover letter and interview prep for one job. One-time payments, no
          subscription.
        </p>
      </div>

      {notice && (
        <div className={`plans-notice ${notice.type || ""}`} role="status">
          {notice.text}
        </div>
      )}

      <div className="plans-balance">
        <p>{balanceText(billing)}</p>
        {onContinue && hasBalance(billing) && (
          <button type="button" className="primary-action-button" onClick={onContinue}>
            {continueLabel || "Continue →"}
          </button>
        )}
      </div>

      {error && (
        <div className="error-message" role="alert">
          {error}
        </div>
      )}

      {plans === null && !error && <p className="applications-loading">Loading plans...</p>}
      {plans && plans.length > 0 && (
        <PlanCards plans={plans} onSelect={buy} busyPlan={busyPlan} />
      )}

      <p className="plans-fineprint">
        🔒 Secure checkout by Stripe. CareerLaunch AI never sees your card
        number. Job matches and the job tracker are always free.
      </p>
    </section>
  );
}

export default Plans;
