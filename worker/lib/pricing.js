/**
 * Authoritative server-side regional pricing catalog (minor units: paise / cents).
 * Mirrors assets/js/pricing.js; backend never trusts client-submitted amounts.
 */

export const REGIONAL_PRICES = {
  in: { label: 'India', cur: 'INR', sign: '₹', s: 9900, e: 17900, f: 49900, was: { s: 29900, e: 49900, f: 150000 } },
  us: { label: 'United States & Americas', cur: 'USD', sign: '$', s: 399, e: 699, f: 1599 },
  ca: { label: 'Canada', cur: 'CAD', sign: 'C$', s: 549, e: 949, f: 2199 },
  eu: { label: 'Europe', cur: 'EUR', sign: '€', s: 349, e: 599, f: 1299 },
  gb: { label: 'United Kingdom', cur: 'GBP', sign: '£', s: 299, e: 499, f: 1099 },
  au: { label: 'Australia & New Zealand', cur: 'AUD', sign: 'A$', s: 599, e: 1099, f: 2299 },
  ae: { label: 'UAE & Gulf', cur: 'AED', sign: 'AED ', s: 900, e: 1700, f: 4300 },
  sa: { label: 'Saudi Arabia', cur: 'SAR', sign: 'SAR ', s: 1000, e: 1700, f: 4400 },
  sg: { label: 'Singapore', cur: 'SGD', sign: 'S$', s: 350, e: 650, f: 1600 },
  as: { label: 'Rest of Asia', cur: 'INR', sign: '₹', s: 20900, e: 37900, f: 97900 },
  za: { label: 'Africa', cur: 'ZAR', sign: 'R', s: 3500, e: 6200, f: 15900 },
};

const PACK_TO_KEY = {
  starter: 's',
  explorer: 'e',
  full: 'f',
};

export function isInternationalCheckoutEnabled(env) {
  return String(env.ENABLE_INTERNATIONAL_CHECKOUT || '').toLowerCase() === 'true';
}

export function resolveRegionCatalog(env, requestedRegion) {
  const intlEnabled = isInternationalCheckoutEnabled(env);
  const clean = typeof requestedRegion === 'string' ? requestedRegion.trim().toLowerCase() : 'in';
  const regionCode = intlEnabled && REGIONAL_PRICES[clean] ? clean : 'in';
  return {
    region: regionCode,
    intlEnabled,
    entry: REGIONAL_PRICES[regionCode],
  };
}

export function getPackPriceForRegion(env, packId, requestedRegion) {
  const key = PACK_TO_KEY[packId];
  if (!key) return null;
  const { region, intlEnabled, entry } = resolveRegionCatalog(env, requestedRegion);
  const amountMinor = entry[key];
  const wasMinor = entry.was ? entry.was[key] : null;
  return {
    pack_id: packId,
    region,
    intl_enabled: intlEnabled,
    currency: entry.cur,
    sign: entry.sign,
    amount_minor: amountMinor,
    amount_major: amountMinor / 100,
    was_minor: wasMinor,
    was_major: wasMinor ? wasMinor / 100 : null,
  };
}

export function formatMoney(amountMinor, currency = 'INR') {
  const major = amountMinor / 100;
  const match = Object.values(REGIONAL_PRICES).find((r) => r.cur === currency);
  const sign = match ? match.sign : `${currency} `;
  const isWhole = Number.isInteger(major) && currency !== 'USD' && currency !== 'CAD';
  const formatted = major.toLocaleString('en-IN', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${sign}${formatted}`;
}
