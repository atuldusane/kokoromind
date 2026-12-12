/*
 * Regional pricing. The page shows the price for the visitor's region,
 * guessed from the device time zone (no permission prompt, nothing sent
 * anywhere) and changeable with the "Prices for" selector.
 *
 * To change a price, edit PRICES. To give a region its own checkout,
 * put its SuperProfile links in LINKS (s = Starter, e = Explorer, f = Full Bundle).
 */
(() => {
  const PRICES = {
    in: { label: 'India', cur: 'INR', s: 99, e: 179, f: 499, was: { s: 299, e: 499, f: 1500 } },
    us: { label: 'United States & Americas', cur: 'USD', s: 3.99, e: 6.99, f: 15.99 },
    ca: { label: 'Canada', cur: 'CAD', s: 5.49, e: 9.49, f: 21.99 },
    eu: { label: 'Europe', cur: 'EUR', s: 3.49, e: 5.99, f: 12.99 },
    gb: { label: 'United Kingdom', cur: 'GBP', s: 2.99, e: 4.99, f: 10.99 },
    au: { label: 'Australia & New Zealand', cur: 'AUD', s: 5.99, e: 10.99, f: 22.99 },
    ae: { label: 'UAE & Gulf', cur: 'AED', s: 9, e: 17, f: 43 },
    sa: { label: 'Saudi Arabia', cur: 'SAR', s: 10, e: 17, f: 44 },
    sg: { label: 'Singapore', cur: 'SGD', s: 3.5, e: 6.5, f: 16 },
    as: { label: 'Rest of Asia', cur: 'INR', s: 209, e: 379, f: 979 },
    za: { label: 'Africa', cur: 'ZAR', s: 35, e: 62, f: 159 },
  };
  const CHECKOUT_SLUG = { s: 'starter', e: 'explorer', f: 'full' };

  const SIGN = { INR: '₹', USD: '$', CAD: 'C$', EUR: '€', GBP: '£', AUD: 'A$', SGD: 'S$', ZAR: 'R' };
  const CANADA = /^America\/(Toronto|Montreal|Vancouver|Edmonton|Winnipeg|Halifax|St_Johns|Regina|Moncton|Glace_Bay|Goose_Bay|Whitehorse|Yellowknife|Iqaluit|Dawson_Creek|Dawson|Fort_Nelson|Cambridge_Bay|Rankin_Inlet|Resolute|Inuvik|Swift_Current|Atikokan|Creston|Nipigon|Thunder_Bay|Rainy_River|Pangnirtung|Blanc-Sablon)$|^Canada\//;

  const guess = () => {
    let tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* old browser */ }
    if (/^Asia\/(Kolkata|Calcutta)$/.test(tz)) return 'in';
    if (CANADA.test(tz)) return 'ca';
    if (/^(America|US)\//.test(tz)) return 'us';
    if (/^Europe\/(London|Belfast|Jersey|Guernsey|Isle_of_Man)$|^GB/.test(tz)) return 'gb';
    if (/^Europe\/|^Atlantic\/(Canary|Madeira|Azores|Faroe|Reykjavik)$/.test(tz)) return 'eu';
    if (/^(Australia\/|NZ|Pacific\/(Auckland|Chatham))/.test(tz)) return 'au';
    if (tz === 'Asia/Riyadh') return 'sa';
    if (/^Asia\/(Dubai|Muscat|Qatar|Kuwait|Bahrain|Aden)$/.test(tz)) return 'ae';
    if (tz === 'Asia/Singapore') return 'sg';
    if (/^(Asia|Indian)\//.test(tz)) return 'as';
    if (/^Africa\//.test(tz)) return 'za';
    if (!tz) return 'in';
    return 'us';
  };

  const fmt = (n, cur, html, cents) => {
    const whole = !cents && Number.isInteger(n) && cur !== 'USD' && cur !== 'CAD';
    const num = n.toLocaleString('en-IN', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
    if (cur === 'INR' && html) return `<span class="rs">₹</span>${num}`;
    if (SIGN[cur]) return `${SIGN[cur]}${num}`;
    return `${num} ${cur}`;
  };

  let region = guess();
  try { const saved = localStorage.getItem('kokoro-region'); if (PRICES[saved]) region = saved; } catch (e) { /* storage blocked */ }

  const apply = () => {
    const P = PRICES[region];
    document.querySelectorAll('.money[data-p]').forEach((el) => {
      const WAS = { ws: 's', we: 'e', w: 'f' };
      const v = WAS[el.dataset.p] ? P.was && P.was[WAS[el.dataset.p]] : P[el.dataset.p];
      if (v == null) return;
      el.innerHTML = fmt(v / (+el.dataset.div || 1), P.cur, !el.closest('.sr'), !!el.dataset.div);
    });
    document.querySelectorAll('[data-india-only]').forEach((el) => { el.hidden = !P.was; });
    const per = { s: P.s / 2, e: P.e / 4, f: P.f / 12 };
    const top = Math.max(per.s, per.e, per.f);
    document.querySelectorAll('.bar[data-p]').forEach((el) => {
      el.style.setProperty('--w', `${((per[el.dataset.p] / top) * 100).toFixed(1)}%`);
    });
    document.querySelectorAll('a[data-pack], a[href*="/checkout/"]').forEach((a) => {
      const box = a.closest('[id^="pack-"]');
      const key = box ? { 'pack-2': 's', 'pack-4': 'e', 'pack-12': 'f' }[box.id] : { 99: 's', 179: 'e', 499: 'f' }[a.dataset.course];
      if (key) {
        a.href = region && region !== 'in'
          ? `/checkout/?pack=${CHECKOUT_SLUG[key]}&region=${encodeURIComponent(region)}`
          : `/checkout/?pack=${CHECKOUT_SLUG[key]}`;
        a.dataset.value = P[key]; // read by analytics.js
        a.dataset.currency = P.cur;
      }
    });
    document.querySelectorAll('.fx-note').forEach((el) => { el.hidden = P.cur === 'INR'; });
    document.documentElement.dataset.region = region;
  };

  const select = document.querySelector('#region');
  if (select) {
    select.innerHTML = Object.entries(PRICES).map(([k, p]) => `<option value="${k}">${p.label} (${SIGN[p.cur] || p.cur})</option>`).join('');
    select.value = region;
    select.closest('.region').hidden = false;
    select.addEventListener('change', () => {
      region = select.value;
      try { localStorage.setItem('kokoro-region', region); } catch (e) { /* storage blocked */ }
      apply();
    });
  }
  apply();
})();
