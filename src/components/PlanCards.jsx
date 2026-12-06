const INCLUDED = [
  "ATS score and keyword analysis",
  "AI-optimized resume (PDF and Word)",
  "Tailored cover letter",
  "Personalized interview prep",
];

function planFeatures(plan) {
  if (plan.days) {
    return [
      `Unlimited applications for ${plan.days} days`,
      ...INCLUDED,
      "No subscription. It doesn't renew.",
    ];
  }
  return [
    `${plan.credits} job applications`,
    `${plan.perApplication} per application`,
    ...INCLUDED,
    "Never expire",
  ];
}

/**
 * Pricing cards. `plans` come from the server (prices from Stripe).
 * With `showFree`, a Free card comes first (landing page).
 */
function PlanCards({ plans, showFree = false, onSelect, busyPlan = "", freeLabel }) {
  return (
    <div className={`pricing-grid ${showFree ? "pricing-grid-4" : "pricing-grid-3"}`}>
      {showFree && (
        <div className="pricing-card">
          <p className="pricing-plan-name">Free</p>
          <div className="pricing-price">
            <span className="pricing-dollar">$0</span>
          </div>
          <p className="pricing-description">Try everything on one job.</p>
          <ul className="pricing-features">
            <li>✓ 1 full application</li>
            {INCLUDED.map((item) => (
              <li key={item}>✓ {item}</li>
            ))}
            <li>✓ Job matches and tracker</li>
          </ul>
          <button
            type="button"
            className="pricing-button pricing-button-free"
            onClick={() => onSelect("free")}
          >
            {freeLabel || "Get Started Free"}
          </button>
        </div>
      )}

      {plans.map((plan) => (
        <div
          key={plan.id}
          className={`pricing-card ${plan.featured ? "pricing-card-pro" : ""}`}
        >
          {plan.featured && <div className="pricing-popular">Most Popular</div>}
          <p className="pricing-plan-name">{plan.name}</p>
          <div className="pricing-price">
            <span className="pricing-dollar">{plan.price}</span>
            <span className="pricing-period">one-time</span>
          </div>
          <p className="pricing-description">{plan.blurb}</p>
          <ul className="pricing-features">
            {planFeatures(plan).map((item) => (
              <li key={item}>✓ {item}</li>
            ))}
          </ul>
          <button
            type="button"
            className={`pricing-button ${
              plan.featured ? "pricing-button-pro" : "pricing-button-free"
            }`}
            onClick={() => onSelect(plan.id)}
            disabled={Boolean(busyPlan)}
          >
            {busyPlan === plan.id ? "Opening checkout..." : `Buy ${plan.name}`}
          </button>
        </div>
      ))}
    </div>
  );
}

export default PlanCards;
