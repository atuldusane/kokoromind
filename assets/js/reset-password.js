(() => {
  const params = new URLSearchParams(location.search);
  const token = (params.get('token') || '').trim();

  const pageTitle = document.querySelector('#page-title');
  const pageLead = document.querySelector('#page-lead');
  const forgotForm = document.querySelector('#forgot-form');
  const resetForm = document.querySelector('#reset-form');
  const notice = document.querySelector('#reset-notice');

  const forgotEmail = document.querySelector('#forgot-email');
  const errForgotEmail = document.querySelector('#err-forgot-email');
  const forgotBtn = document.querySelector('#forgot-btn');

  const newPass = document.querySelector('#new-password');
  const confirmPass = document.querySelector('#confirm-password');
  const errNewPass = document.querySelector('#err-new-password');
  const errConfirmPass = document.querySelector('#err-confirm-password');
  const resetBtn = document.querySelector('#reset-btn');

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

  const setNotice = (html, variant = '') => {
    notice.className = `notice${variant ? ` ${variant}` : ''}`;
    notice.innerHTML = html;
    notice.hidden = false;
  };

  const setFieldError = (input, errEl, show, msg) => {
    input.setAttribute('aria-invalid', show ? 'true' : 'false');
    if (msg) errEl.textContent = msg;
    errEl.hidden = !show;
  };

  if (token) {
    pageTitle.textContent = 'Set your password';
    pageLead.textContent = 'Create a password for your Kokoromind parent account so you can sign in anytime from any device.';
    forgotForm.hidden = true;
    resetForm.hidden = false;
  }

  forgotEmail.addEventListener('input', () => setFieldError(forgotEmail, errForgotEmail, false));
  newPass.addEventListener('input', () => setFieldError(newPass, errNewPass, false));
  confirmPass.addEventListener('input', () => setFieldError(confirmPass, errConfirmPass, false));

  let sendingForgot = false;
  forgotForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sendingForgot) return;
    notice.hidden = true;

    const email = forgotEmail.value.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFieldError(forgotEmail, errForgotEmail, true, 'Please enter a valid email address.');
      forgotEmail.focus();
      return;
    }

    sendingForgot = true;
    forgotBtn.disabled = true;
    forgotBtn.textContent = 'Sending link…';

    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      sendingForgot = false;
      forgotBtn.disabled = false;
      forgotBtn.textContent = 'Send password link';

      if (!res.ok || !data.ok) {
        setNotice(`<h3>Could not send link</h3><p>${data.error || 'Please try again.'}</p>`, 'error');
        return;
      }

      setNotice(
        `<h3>Check your inbox</h3>
         <p>${data.message}</p>`,
        'success'
      );
    } catch {
      sendingForgot = false;
      forgotBtn.disabled = false;
      forgotBtn.textContent = 'Send password link';
      setNotice('<h3>Connection error</h3><p>Please try again in a moment.</p>', 'error');
    }
  });

  let savingReset = false;
  resetForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (savingReset) return;
    notice.hidden = true;

    const password = newPass.value;
    const confirm = confirmPass.value;

    let firstInvalid = null;
    if (password.length < 8) {
      setFieldError(newPass, errNewPass, true, 'Password must be at least 8 characters.');
      firstInvalid = firstInvalid || newPass;
    }
    if (password !== confirm) {
      setFieldError(confirmPass, errConfirmPass, true, 'Passwords do not match.');
      firstInvalid = firstInvalid || confirmPass;
    }
    if (firstInvalid) {
      firstInvalid.focus();
      return;
    }

    savingReset = true;
    resetBtn.disabled = true;
    resetBtn.textContent = 'Saving password…';

    try {
      const headers = { 'content-type': 'application/json' };
      const devId = getDeviceId();
      if (devId) headers['x-device-id'] = devId;

      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        savingReset = false;
        resetBtn.disabled = false;
        resetBtn.textContent = 'Save password & continue';
        setNotice(
          `<h3>Link invalid or expired</h3>
           <p>${data.error || 'Please request a new password reset link.'}</p>
           <div class="notice-actions"><a class="btn light" href="/reset-password/">Request a new link</a></div>`,
          'error'
        );
        return;
      }

      resetForm.hidden = true;
      setNotice(
        `<h3>Password saved!</h3>
         <p>You are now signed in as <strong>${data.user.email}</strong>.</p>
         <div class="notice-actions">
           <a class="btn" href="/dashboard/">Open my courses</a>
           <a class="btn light" href="/login/">Parent login</a>
         </div>`,
        'success'
      );
    } catch {
      savingReset = false;
      resetBtn.disabled = false;
      resetBtn.textContent = 'Save password & continue';
      setNotice('<h3>Connection error</h3><p>Please try again in a moment.</p>', 'error');
    }
  });
})();
