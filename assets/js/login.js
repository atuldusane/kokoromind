(() => {
  const form = document.querySelector('#login-form');
  const emailInput = document.querySelector('#login-email');
  const passwordInput = document.querySelector('#login-password');
  const errEmail = document.querySelector('#err-email');
  const errPassword = document.querySelector('#err-password');
  const loginBtn = document.querySelector('#login-btn');
  const notice = document.querySelector('#login-notice');
  const banner = document.querySelector('#session-banner');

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

  const setNotice = (el, html, variant = '') => {
    el.className = `notice${variant ? ` ${variant}` : ''}`;
    el.innerHTML = html;
    el.hidden = false;
  };

  const setFieldError = (input, errEl, show, msg) => {
    input.setAttribute('aria-invalid', show ? 'true' : 'false');
    if (msg) errEl.textContent = msg;
    errEl.hidden = !show;
  };

  emailInput.addEventListener('input', () => setFieldError(emailInput, errEmail, false));
  passwordInput.addEventListener('input', () => setFieldError(passwordInput, errPassword, false));

  // Show contextual banner if redirected from an evicted/expired link or password reset
  const params = new URLSearchParams(location.search);
  const reason = params.get('reason');
  if (reason === 'evicted') {
    setNotice(
      banner,
      '<h3>Signed out on this device</h3><p>Your account allows up to 2 devices at a time and was signed in on another device. Log in again to continue here.</p>'
    );
  } else if (reason === 'expired' || reason === 'expired_link' || reason === 'invalid_link') {
    setNotice(
      banner,
      '<h3>Link expired</h3><p>Please log in with your password or request a fresh reset link below.</p>'
    );
  }

  // Check if parent already has an active session
  fetch('/api/auth/me', { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data?.authenticated) {
        form.hidden = true;
        setNotice(
          notice,
          `<h3>You are signed in</h3>
           <p>Signed in as <strong>${data.user.name}</strong> (${data.user.email}).</p>
           <div class="notice-actions">
             <a class="btn" href="/dashboard/">Open my courses</a>
             <button id="logout-btn" class="btn light" type="button">Log out</button>
           </div>`,
          'success'
        );
        document.querySelector('#logout-btn')?.addEventListener('click', async () => {
          await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
          location.reload();
        });
      }
    })
    .catch(() => {});

  let submitting = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submitting) return;
    notice.hidden = true;

    const email = emailInput.value.trim().toLowerCase();
    const password = passwordInput.value;

    let firstInvalid = null;
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFieldError(emailInput, errEmail, true, 'Please enter a valid email address.');
      firstInvalid = firstInvalid || emailInput;
    }
    if (!password) {
      setFieldError(passwordInput, errPassword, true, 'Please enter your password.');
      firstInvalid = firstInvalid || passwordInput;
    }
    if (firstInvalid) {
      firstInvalid.focus();
      return;
    }

    submitting = true;
    loginBtn.disabled = true;
    loginBtn.textContent = 'Signing in…';

    try {
      const headers = { 'content-type': 'application/json' };
      const devId = getDeviceId();
      if (devId) headers['x-device-id'] = devId;

      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        submitting = false;
        loginBtn.disabled = false;
        loginBtn.textContent = 'Log in to my courses';
        setNotice(
          notice,
          `<h3>Could not sign in</h3><p>${data.error || 'Please check your email and password.'}</p>`,
          'error'
        );
        return;
      }

      form.hidden = true;
      setNotice(
        notice,
        `<h3>Welcome back, ${data.user.name}!</h3>
         <p>You are now signed in (${data.user.email}).${data.evicted_count ? ' An older device session was signed out to stay within the 2-device limit.' : ''}</p>
         <div class="notice-actions">
           <a class="btn" href="/dashboard/">Go to my courses</a>
         </div>`,
        'success'
      );
    } catch {
      submitting = false;
      loginBtn.disabled = false;
      loginBtn.textContent = 'Log in to my courses';
      setNotice(
        notice,
        '<h3>Connection error</h3><p>Could not reach the server. Please try again.</p>',
        'error'
      );
    }
  });
})();
