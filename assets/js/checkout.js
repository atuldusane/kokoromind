(() => {
  const PACKS = {
    starter: {
      id: 'starter',
      title: 'Starter Pack',
      priceInr: 99,
      wasInr: 299,
      discountLabel: '67% off',
      popular: false,
      features: [
        'Introduction video for parents & kids',
        '2 full guided craft workshops (Unlisted HD streams)',
        '2 printable activity worksheets & parent takeaway PDFs',
        'Recommended everyday materials list per session',
        'Instant dashboard login via email + community invite',
      ],
    },
    explorer: {
      id: 'explorer',
      title: 'Explorer Pack',
      priceInr: 179,
      wasInr: 499,
      discountLabel: '64% off',
      popular: false,
      features: [
        'Introduction video for parents & kids',
        '4 full guided craft workshops (Unlisted HD streams)',
        '4 printable activity worksheets & parent takeaway PDFs',
        'Recommended everyday materials list per session',
        'Instant dashboard login via email + community invite',
      ],
    },
    full: {
      id: 'full',
      title: 'Full Bundle',
      priceInr: 499,
      wasInr: 1500,
      discountLabel: '67% off',
      popular: true,
      features: [
        'Introduction video for parents & kids',
        'All 12 full guided craft workshops (Unlisted HD streams)',
        'All 12 printable worksheets & parent takeaway PDFs',
        'Certificate of completion included',
        'Instant dashboard login via email + community invite',
      ],
    },
  };

  const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.500 18.200 3.800 12.500l2-2 3.700 3.700 8.700-8.700 2 2z"/></svg>';

  const params = new URLSearchParams(location.search);
  let activePackId = PACKS[params.get('pack')] ? params.get('pack') : 'starter';
  let activeRegion = (params.get('region') || '').toLowerCase();
  if (!activeRegion) {
    try { activeRegion = localStorage.getItem('kokoro-region') || 'in'; } catch { activeRegion = 'in'; }
  }
  let activeCurrency = 'INR';
  let activeSign = '₹';

  const formatAmt = (amt, sign, cur) => {
    const whole = Number.isInteger(amt) && cur !== 'USD' && cur !== 'CAD';
    const num = amt.toLocaleString('en-IN', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
    return sign === '₹' ? `<span class="rs">₹</span>${num}` : `${sign}${num}`;
  };
  const formatPlainAmt = (amt, sign, cur) => {
    const whole = Number.isInteger(amt) && cur !== 'USD' && cur !== 'CAD';
    const num = amt.toLocaleString('en-IN', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
    return `${sign}${num}`;
  };

  const tabs = [...document.querySelectorAll('.pack-tab')];
  const summaryCard = document.querySelector('#order-summary');
  const sumBadge = document.querySelector('#sum-badge');
  const sumTitle = document.querySelector('#sum-title');
  const sumAmt = document.querySelector('#sum-amt');
  const sumWas = document.querySelector('#sum-was');
  const sumOff = document.querySelector('#sum-off');
  const sumList = document.querySelector('#sum-list');
  const sumTotal = document.querySelector('#sum-total');
  const payBtn = document.querySelector('#pay-btn');

  const form = document.querySelector('#checkout-form');
  const nameInput = document.querySelector('#parent-name');
  const emailInput = document.querySelector('#parent-email');
  const phoneInput = document.querySelector('#parent-phone');
  const errName = document.querySelector('#err-name');
  const errEmail = document.querySelector('#err-email');
  const errPhone = document.querySelector('#err-phone');
  const notice = document.querySelector('#checkout-notice');

  const setNotice = (html, isError = false) => {
    notice.classList.toggle('error', isError);
    if (isError) notice.classList.remove('success');
    notice.innerHTML = html;
    notice.hidden = false;
    notice.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  let submitting = false;
  const setBusy = (busy, label) => {
    submitting = busy;
    payBtn.disabled = busy;
    if (label) {
      payBtn.textContent = label;
    } else {
      const p = PACKS[activePackId];
      const displayAmt = p.displayPrice ?? p.priceInr;
      payBtn.textContent = `Proceed to pay ${formatPlainAmt(displayAmt, activeSign, activeCurrency)}`;
    }
  };

  const renderPack = (packId) => {
    activePackId = PACKS[packId] ? packId : 'starter';
    const pack = PACKS[activePackId];
    const displayAmt = pack.displayPrice ?? pack.priceInr;

    tabs.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.pack === activePackId));
      const p = PACKS[btn.dataset.pack];
      const span = btn.querySelector('span');
      if (p && span) {
        const countLabel = p.id === 'starter' ? '2 workshops' : p.id === 'explorer' ? '4 workshops' : 'All 12 workshops';
        span.innerHTML = `${countLabel} · ${formatAmt(p.displayPrice ?? p.priceInr, activeSign, activeCurrency)}`;
      }
    });

    summaryCard.classList.toggle('is-full', pack.id === 'full');
    sumBadge.hidden = !pack.popular;
    sumTitle.textContent = pack.title;
    sumAmt.innerHTML = formatAmt(displayAmt, activeSign, activeCurrency);
    const wasRow = sumWas.closest('.sum-was');
    if (wasRow) wasRow.hidden = activeCurrency !== 'INR' || !pack.wasInr;
    if (sumOff) sumOff.hidden = activeCurrency !== 'INR';
    sumWas.textContent = String(pack.wasInr);
    sumOff.textContent = pack.discountLabel;
    sumTotal.innerHTML = formatAmt(displayAmt, activeSign, activeCurrency);
    if (!payBtn.disabled) {
      payBtn.textContent = `Proceed to pay ${formatPlainAmt(displayAmt, activeSign, activeCurrency)}`;
    }
    sumList.innerHTML = pack.features.map((item) => `<li>${CHECK_SVG}<span>${item}</span></li>`).join('');

    const trustEl = document.querySelector('.trust-line span');
    if (trustEl) {
      trustEl.textContent =
        activeCurrency === 'INR'
          ? 'Secured by Razorpay · UPI, Cards & NetBanking (settled in INR)'
          : `Secured by Razorpay · Cards & International Payments (${activeCurrency})`;
    }

    const url = new URL(location.href);
    url.searchParams.set('pack', activePackId);
    history.replaceState(null, '', url);
  };

  tabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (payBtn.disabled) return;
      renderPack(btn.dataset.pack);
      notice.hidden = true;
    });
  });

  const normalizePhone = (raw) => {
    const cleaned = raw.trim().replace(/[\s\-()]/g, '');
    if (/^\d{10}$/.test(cleaned)) return `+91${cleaned}`;
    if (/^0\d{10}$/.test(cleaned)) return `+91${cleaned.slice(1)}`;
    if (/^91\d{10}$/.test(cleaned)) return `+${cleaned}`;
    if (/^\+[1-9]\d{7,14}$/.test(cleaned)) return cleaned;
    return null;
  };

  const setFieldError = (input, errorEl, show, message) => {
    input.setAttribute('aria-invalid', show ? 'true' : 'false');
    if (message) errorEl.textContent = message;
    errorEl.hidden = !show;
  };

  nameInput.addEventListener('input', () => setFieldError(nameInput, errName, false));
  emailInput.addEventListener('input', () => setFieldError(emailInput, errEmail, false));
  phoneInput.addEventListener('input', () => setFieldError(phoneInput, errPhone, false));

  const getDeviceId = () => {
    try {
      let id = localStorage.getItem('km_device_id');
      if (!id) {
        id = (crypto.randomUUID && crypto.randomUUID()) || String(Math.random()).slice(2);
        localStorage.setItem('km_device_id', id);
      }
      return id;
    } catch {
      return '';
    }
  };

  const verifyPayment = async (rzpResponse, pack) => {
    setBusy(true, 'Verifying payment…');
    try {
      const headers = { 'content-type': 'application/json' };
      const devId = getDeviceId();
      if (devId) headers['x-device-id'] = devId;

      const res = await fetch('/api/checkout/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          razorpay_order_id: rzpResponse.razorpay_order_id,
          razorpay_payment_id: rzpResponse.razorpay_payment_id,
          razorpay_signature: rzpResponse.razorpay_signature,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setBusy(false);
        setNotice(
          `<h3>Payment verification failed</h3><p>${data.error || 'Please contact support with your payment ID if your account was debited.'}</p>`,
          true
        );
        return;
      }

      try {
        if (window.fbq) {
          window.fbq(
            'track',
            'Purchase',
            {
              content_name: pack.title,
              content_type: 'product',
              value: pack.displayPrice ?? pack.priceInr,
              currency: activeCurrency,
            },
            { eventID: rzpResponse.razorpay_payment_id }
          );
        }
      } catch (err) { /* pixel blocked */ }

      form.hidden = true;
      notice.classList.add('success');
      const channels = [];
      if (data.email_status === 'sent') channels.push('email');
      if (data.whatsapp_status === 'sent') channels.push('WhatsApp');
      const emailMsg = channels.length
        ? `We sent your login details and community invite via <strong>${channels.join(' &amp; ')}</strong> to <strong>${data.user.email}</strong>.`
        : `Your access is active for <strong>${data.user.email}</strong>.`;
      const actionHtml = data.setup_url
        ? `<div class="notice-actions"><a class="btn" href="${data.setup_url}">Set your password &amp; continue</a><a class="btn light" href="/login/">Parent login</a></div>`
        : `<div class="notice-actions"><a class="btn" href="/dashboard/">Open my courses</a><a class="btn light" href="/login/">Parent login</a></div>`;

      setNotice(`
        <h3>Payment verified &amp; enrollment confirmed!</h3>
        <p>Welcome, <strong>${data.user.name}</strong>! Your <strong>${data.pack_title}</strong> is unlocked. ${emailMsg}</p>
        ${actionHtml}
      `);
    } catch (err) {
      setBusy(false);
      setNotice(
        '<h3>Verification network error</h3><p>Your payment succeeded, but we could not verify immediately. Please wait a moment and check your email, or refresh.</p>',
        true
      );
    }
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submitting) return;
    notice.hidden = true;
    notice.classList.remove('error');

    const name = nameInput.value.trim();
    const email = emailInput.value.trim().toLowerCase();
    const normalizedPhone = normalizePhone(phoneInput.value);

    let firstInvalid = null;
    if (name.length < 2) {
      setFieldError(nameInput, errName, true, 'Please enter your full name.');
      firstInvalid = firstInvalid || nameInput;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFieldError(emailInput, errEmail, true, 'Please enter a valid email address.');
      firstInvalid = firstInvalid || emailInput;
    }
    if (!normalizedPhone) {
      setFieldError(
        phoneInput,
        errPhone,
        true,
        'Enter a valid 10-digit Indian mobile number or international format (e.g. +971501234567).'
      );
      firstInvalid = firstInvalid || phoneInput;
    }

    if (firstInvalid) {
      firstInvalid.focus();
      return;
    }

    const pack = PACKS[activePackId];
    const displayAmt = pack.displayPrice ?? pack.priceInr;
    try {
      if (window.fbq) {
        window.fbq('track', 'AddPaymentInfo', {
          content_name: pack.title,
          content_type: 'product',
          value: displayAmt,
          currency: activeCurrency,
        });
      }
    } catch (err) { /* pixel blocked */ }

    setBusy(true, 'Creating order…');

    try {
      const res = await fetch('/api/checkout/create-order', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          pack_id: pack.id,
          region: activeRegion,
          name,
          email,
          phone: normalizedPhone,
        }),
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        setBusy(false);
        const heading =
          data.code === 'RAZORPAY_NOT_CONFIGURED'
            ? 'Razorpay keys needed in .dev.vars'
            : 'Could not start checkout';
        setNotice(`<h3>${heading}</h3><p>${data.error || 'Please try again.'}</p>`, true);
        return;
      }

      if (typeof window.Razorpay !== 'function') {
        setBusy(false);
        setNotice(
          '<h3>Razorpay checkout failed to load</h3><p>Please check your internet connection or disable script blockers and try again.</p>',
          true
        );
        return;
      }

      const rzp = new window.Razorpay({
        key: data.razorpay_key_id,
        amount: data.order.amount_paise,
        currency: data.order.currency,
        name: 'Kokoromind',
        description: `${data.order.pack_title} · 12 months access`,
        order_id: data.order.razorpay_order_id,
        prefill: data.prefill,
        notes: { pack_id: data.order.pack_id },
        theme: { color: '#CF1468' },
        modal: {
          ondismiss: () => {
            setBusy(false);
          },
        },
        handler: (response) => verifyPayment(response, pack),
      });

      rzp.on('payment.failed', (resp) => {
        setBusy(false);
        const msg = resp?.error?.description || 'Payment was not completed. You can try again.';
        setNotice(`<h3>Payment failed</h3><p>${msg}</p>`, true);
      });

      rzp.open();
    } catch (err) {
      setBusy(false);
      setNotice(
        '<h3>Connection error</h3><p>Could not reach the server. Please check your connection and try again.</p>',
        true
      );
    }
  });

  renderPack(activePackId);

  // Sync authoritative currency/prices from Worker (INR-only or multi-currency when enabled)
  fetch(`/api/packs?region=${encodeURIComponent(activeRegion)}`)
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (!data?.ok || !Array.isArray(data.packs)) return;
      activeRegion = data.region || 'in';
      activeCurrency = data.currency || 'INR';
      activeSign = data.currency_sign || '₹';
      data.packs.forEach((srv) => {
        if (PACKS[srv.id]) {
          PACKS[srv.id].displayPrice = srv.price;
        }
      });
      renderPack(activePackId);
    })
    .catch(() => {});
})();
