function seededRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function generateCustomerChurnCsv(rows = 240): string {
  const rng = seededRng(2026);
  const contracts = ['Month-to-month', 'One year', 'Two year'];
  const plans = ['Fiber optic', 'DSL', 'Basic'];
  const lines = [
    'tenure_months,monthly_charges,support_tickets,contract_type,internet_plan,autopay,churn',
  ];

  for (let i = 0; i < rows; i++) {
    const tenure = Math.floor(1 + rng() * 68);
    const contract = contracts[Math.floor(rng() * contracts.length)];
    const plan = plans[Math.floor(rng() * plans.length)];
    const autopay = rng() > 0.45 ? 'Yes' : 'No';
    const baseCharge = plan === 'Fiber optic' ? 78 : plan === 'DSL' ? 54 : 32;
    const monthly = Number((baseCharge + rng() * 35).toFixed(2));
    const tickets = Math.floor(rng() * 7);

    // Realistic non-linear churn probability
    let logit = -1.3;
    if (contract === 'Month-to-month') logit += 1.45;
    if (contract === 'Two year') logit -= 1.25;
    if (tenure < 12) logit += 0.9;
    if (tenure > 40) logit -= 0.8;
    if (tickets >= 4) logit += 1.35;
    if (monthly > 85) logit += 0.55;
    if (autopay === 'No') logit += 0.4;
    logit += (rng() - 0.5) * 0.8;

    const prob = 1 / (1 + Math.exp(-logit));
    const churn = prob > 0.5 ? 'Yes' : 'No';

    // Inject ~3% realistic missing values for preprocessing demonstration
    const tenureCell = rng() < 0.03 ? '' : String(tenure);
    const ticketsCell = rng() < 0.025 ? '' : String(tickets);
    const planCell = rng() < 0.02 ? '' : plan;

    lines.push(`${tenureCell},${monthly},${ticketsCell},${contract},${planCell},${autopay},${churn}`);
  }
  return lines.join('\n');
}

export function generateHousingRegressionCsv(rows = 220): string {
  const rng = seededRng(8842);
  const neighborhoods = ['Northgate', 'Harborview', 'Midtown', 'Oakridge'];
  const lines = [
    'sqft,bedrooms,bathrooms,house_age_years,distance_km,neighborhood,price_k',
  ];

  for (let i = 0; i < rows; i++) {
    const sqft = Math.round(750 + rng() * 2650);
    const bedrooms = Math.min(6, Math.max(1, Math.round(sqft / 620 + (rng() - 0.5))));
    const bathrooms = Number(Math.max(1, bedrooms * 0.75 + (rng() - 0.4)).toFixed(1));
    const age = Math.floor(rng() * 55);
    const dist = Number((1.2 + rng() * 22).toFixed(1));
    const hood = neighborhoods[Math.floor(rng() * neighborhoods.length)];

    const hoodPremium =
      hood === 'Harborview' ? 115 : hood === 'Midtown' ? 80 : hood === 'Northgate' ? 45 : 20;

    const price =
      85 +
      sqft * 0.165 +
      bedrooms * 18 +
      bathrooms * 24 -
      age * 1.15 -
      dist * 3.8 +
      hoodPremium +
      (rng() - 0.5) * 34;

    const ageCell = rng() < 0.03 ? '' : String(age);
    const sqftCell = rng() < 0.02 ? '' : String(sqft);

    lines.push(
      `${sqftCell},${bedrooms},${bathrooms},${ageCell},${dist},${hood},${Math.max(95, price).toFixed(1)}`
    );
  }
  return lines.join('\n');
}
