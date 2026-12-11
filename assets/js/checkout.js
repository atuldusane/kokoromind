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

  const renderPack = (packId) => {
    activePackId = PACKS[packId] ? packId : 'starter';
    const pack = PACKS[activePackId];

    tabs.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.pack === activePackId));
    });

    summaryCard.classList.toggle('is-full', pack.id === 'full');
    sumBadge.hidden = !pack.popular;
    sumTitle.textContent = pack.title;
    sumAmt.innerHTML = `<span class="rs">₹</span>${pack.priceInr}`;
    sumWas.textContent = String(pack.wasInr);
    sumOff.textContent = pack.discountLabel;
    sumTotal.innerHTML = `<span class="rs">₹</span>${pack.priceInr}`;
    payBtn.textContent = `Proceed to pay ₹${pack.priceInr}`;
    sumList.innerHTML = pack.features.map((item) => `<li>${CHECK_SVG}<span>${item}</span></li>`).join('');

    const url = new URL(location.href);
    url.searchParams.set('pack', activePackId);
    history.replaceState(null, '', url);
  };

  tabs.forEach((btn) => {
    btn.addEventListener('click', () => {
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

  form.addEventListener('submit', (e) => {
    e.preventDefault();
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
    const payload = {
      pack_id: pack.id,
      amount_inr: pack.priceInr,
      name,
      email,
      phone: normalizedPhone,
    };

    try {
      if (window.fbq) {
        window.fbq('track', 'AddPaymentInfo', {
          content_name: pack.title,
          content_type: 'product',
          value: pack.priceInr,
          currency: 'INR',
        });
      }
    } catch (err) { /* pixel blocked */ }

    // Step 1 preview: Step 3 will replace this block with POST /api/checkout/create-order + Razorpay modal
    notice.innerHTML = `
      <h3>Step 1 Checkout Ready (Local UI Verified)</h3>
      <p>Your form details are validated. In Step 2 &amp; 3, this button will call <code>POST /api/checkout/create-order</code> and open the Razorpay payment modal.</p>
      <pre>${JSON.stringify(payload, null, 2)}</pre>
    `;
    notice.hidden = false;
  });

  renderPack(activePackId);
})();
