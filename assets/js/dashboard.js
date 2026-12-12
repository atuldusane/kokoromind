(() => {
  const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.500 18.200 3.800 12.500l2-2 3.700 3.700 8.700-8.700 2 2z"/></svg>';

  const loadingEl = document.querySelector('#dash-loading');
  const appEl = document.querySelector('#dash-app');
  const logoutBtn = document.querySelector('#logout-btn');
  const greetingEl = document.querySelector('#dash-greeting');
  const badgesEl = document.querySelector('#dash-badges');
  const bannersEl = document.querySelector('#dash-banners');
  const statusEl = document.querySelector('#dash-status');
  const noAccessEl = document.querySelector('#dash-no-access');
  const dashGridEl = document.querySelector('#dash-grid');

  const sessionListEl = document.querySelector('#session-list');
  const activeKickerEl = document.querySelector('#active-kicker');
  const activeTitleEl = document.querySelector('#active-title');
  const activeSummaryEl = document.querySelector('#active-summary');
  const videoWrapEl = document.querySelector('#video-wrap');
  const attGridEl = document.querySelector('#att-grid');
  const matListEl = document.querySelector('#mat-list');

  const ordersCardEl = document.querySelector('#orders-card');
  const ordersListEl = document.querySelector('#orders-list');

  let dashboardData = null;
  let selectedSessionId = null;

  const esc = (str = '') =>
    String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const setStatus = (html, variant = '') => {
    statusEl.className = `notice${variant ? ` ${variant}` : ''}`;
    statusEl.innerHTML = html;
    statusEl.hidden = false;
  };

  const formatDate = (iso) => {
    if (!iso) return '';
    const d = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  const renderActiveSession = (session) => {
    selectedSessionId = session.id;
    [...sessionListEl.querySelectorAll('.session-btn')].forEach((btn) => {
      btn.setAttribute('aria-current', String(btn.dataset.id === session.id));
    });

    activeKickerEl.textContent =
      session.session_number === 0
        ? `${session.course_level} · Introduction`
        : `${session.course_level} · Session ${session.session_number}`;
    activeTitleEl.textContent = session.title;
    activeSummaryEl.textContent = session.summary;

    const embedUrl = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(session.youtube_video_id)}?rel=0&playsinline=1&enablejsapi=1`;
    videoWrapEl.innerHTML = `<iframe src="${embedUrl}" title="${esc(session.title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;

    const files = [
      { key: 'worksheet_url', label: 'Printable Worksheet', sub: 'Download PDF' },
      { key: 'takeaway_url', label: "Parent's Takeaway", sub: 'Download PDF' },
      { key: 'materials_url', label: 'Materials Guide', sub: 'Download PDF' },
    ];
    attGridEl.innerHTML = files
      .filter((f) => session.attachments && session.attachments[f.key])
      .map(
        (f) => `<a class="att-link" href="${esc(session.attachments[f.key])}" download>
          <span>${esc(f.label)}</span>
          <small>${f.sub} →</small>
        </a>`
      )
      .join('');

    const materials = Array.isArray(session.materials_list) ? session.materials_list : [];
    matListEl.innerHTML = materials.length
      ? materials.map((item) => `<li>${CHECK_SVG}<span>${esc(item)}</span></li>`).join('')
      : `<li>${CHECK_SVG}<span>Everyday household art supplies (paper, crayons, glue).</span></li>`;
  };

  const startUpgrade = async (upgrade, buttonEl) => {
    statusEl.hidden = true;
    buttonEl.disabled = true;
    const origText = buttonEl.textContent;
    buttonEl.textContent = 'Starting upgrade…';

    try {
      const res = await fetch('/api/upgrade/create-order', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ target_pack_id: upgrade.target_pack_id }),
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        buttonEl.disabled = false;
        buttonEl.textContent = origText;
        setStatus(`<h3>Could not start upgrade</h3><p>${esc(data.error || 'Please try again.')}</p>`, 'error');
        return;
      }

      if (typeof window.Razorpay !== 'function') {
        buttonEl.disabled = false;
        buttonEl.textContent = origText;
        setStatus('<h3>Payment window blocked</h3><p>Please check your internet connection or script blocker and try again.</p>', 'error');
        return;
      }

      const rzp = new window.Razorpay({
        key: data.razorpay_key_id,
        amount: data.order.amount_paise,
        currency: data.order.currency,
        name: 'Kokoromind',
        description: data.order.pack_title,
        order_id: data.order.razorpay_order_id,
        prefill: data.prefill,
        theme: { color: '#CF1468' },
        modal: {
          ondismiss: () => {
            buttonEl.disabled = false;
            buttonEl.textContent = origText;
          },
        },
        handler: async (resp) => {
          buttonEl.textContent = 'Unlocking sessions…';
          const verifyRes = await fetch('/api/checkout/verify', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              razorpay_order_id: resp.razorpay_order_id,
              razorpay_payment_id: resp.razorpay_payment_id,
              razorpay_signature: resp.razorpay_signature,
            }),
          });
          const verifyData = await verifyRes.json();
          if (!verifyRes.ok || !verifyData.ok) {
            buttonEl.disabled = false;
            buttonEl.textContent = origText;
            setStatus(`<h3>Upgrade verification failed</h3><p>${esc(verifyData.error || 'Please contact support.')}</p>`, 'error');
            return;
          }
          setStatus(`<h3>Upgrade unlocked!</h3><p>Welcome to <strong>${esc(verifyData.pack_title)}</strong>. Refreshing your sessions…</p>`, 'success');
          await loadDashboard();
        },
      });
      rzp.open();
    } catch {
      buttonEl.disabled = false;
      buttonEl.textContent = origText;
      setStatus('<h3>Connection error</h3><p>Could not reach the server. Please try again.</p>', 'error');
    }
  };

  const renderDashboard = (data) => {
    dashboardData = data;
    greetingEl.textContent = `Welcome, ${data.user.name}`;

    const highest = data.entitlements[0];
    const badges = [];
    if (highest) {
      badges.push(`<span class="pill ink">${esc(highest.title)}</span>`);
      badges.push(`<span class="pill sun">Access until ${esc(formatDate(highest.expires_at))}</span>`);
    }
    badges.push(`<span class="pill">${data.active_sessions} of ${data.max_sessions} devices active</span>`);
    badgesEl.innerHTML = badges.join('');

    const banners = [];
    if (data.whatsapp_community_url) {
      banners.push(`
        <div class="banner-card">
          <div>
            <h2>Parent WhatsApp Community</h2>
            <p>Share artwork, ask questions, and connect with other Kokoromind parents.</p>
          </div>
          <div class="banner-actions">
            <a class="btn ink" href="${esc(data.whatsapp_community_url)}" target="_blank" rel="noopener">Join WhatsApp community →</a>
          </div>
        </div>
      `);
    }
    if (data.upgrades && data.upgrades.length > 0) {
      const buttonsHtml = data.upgrades
        .map(
          (u) =>
            `<button type="button" class="btn" data-upgrade="${esc(u.target_pack_id)}">Upgrade to ${esc(u.title)} <span style="white-space:nowrap">(<span class="rs">₹</span>${u.upgrade_price_inr})</span></button>`
        )
        .join('');
      banners.push(`
        <div class="banner-card upgrade">
          <div>
            <h2>Unlock more workshops</h2>
            <p>Pay only the price difference to upgrade your existing pack anytime.</p>
          </div>
          <div class="banner-actions">${buttonsHtml}</div>
        </div>
      `);
    }
    bannersEl.innerHTML = banners.join('');

    bannersEl.querySelectorAll('[data-upgrade]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = data.upgrades.find((u) => u.target_pack_id === btn.dataset.upgrade);
        if (target) startUpgrade(target, btn);
      });
    });

    const unlocked = data.sessions.filter((s) => !s.locked);
    if (unlocked.length === 0) {
      noAccessEl.hidden = false;
      dashGridEl.hidden = true;
    } else {
      noAccessEl.hidden = true;
      dashGridEl.hidden = false;
      sessionListEl.innerHTML = data.sessions
        .map((s) => {
          const numLabel = s.session_number === 0 ? 'Intro' : `Session ${s.session_number}`;
          if (s.locked) {
            return `<button type="button" class="session-btn is-locked" disabled>
              <div>
                <span class="session-num">${esc(numLabel)}</span>
                <span class="session-title">${esc(s.title)}</span>
              </div>
              <span class="session-tag">Locked</span>
            </button>`;
          }
          return `<button type="button" class="session-btn" data-id="${esc(s.id)}">
            <div>
              <span class="session-num">${esc(numLabel)}</span>
              <span class="session-title">${esc(s.title)}</span>
            </div>
            <span class="session-tag">Watch</span>
          </button>`;
        })
        .join('');

      sessionListEl.querySelectorAll('.session-btn[data-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const target = unlocked.find((s) => s.id === btn.dataset.id);
          if (target) renderActiveSession(target);
        });
      });

      const initial = unlocked.find((s) => s.id === selectedSessionId) || unlocked[0];
      renderActiveSession(initial);
    }

    if (data.orders && data.orders.length > 0) {
      ordersCardEl.hidden = false;
      ordersListEl.innerHTML = data.orders
        .map(
          (o) => `<div class="order-row">
            <div>
              <strong>${esc(o.pack_title)}${o.is_upgrade ? ' (Upgrade)' : ''}</strong>
              <div class="order-meta">${esc(formatDate(o.paid_at))} · Order ${esc(o.razorpay_order_id)} · ${esc(o.status.toUpperCase())}</div>
            </div>
            <div class="order-amt">${esc(o.amount_formatted || `₹${o.amount_inr}`)}</div>
          </div>`
        )
        .join('');
    }
  };

  const loadDashboard = async () => {
    try {
      const res = await fetch('/api/dashboard', { credentials: 'same-origin' });
      const data = await res.json();
      if (res.status === 401) {
        location.replace(`/login/?reason=${encodeURIComponent(data.reason || 'unauthenticated')}`);
        return;
      }
      if (!res.ok || !data.ok) {
        loadingEl.innerHTML = `<h1>Could not load dashboard</h1><p class="lead">${esc(data.error || 'Please refresh the page.')}</p>`;
        return;
      }
      loadingEl.hidden = true;
      appEl.hidden = false;
      logoutBtn.hidden = false;
      renderDashboard(data);
    } catch {
      loadingEl.innerHTML = '<h1>Connection error</h1><p class="lead">Please check your connection and refresh.</p>';
    }
  };

  logoutBtn.addEventListener('click', async () => {
    logoutBtn.disabled = true;
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    location.replace('/login/');
  });

  loadDashboard();
})();
