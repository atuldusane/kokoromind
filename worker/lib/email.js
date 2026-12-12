/**
 * Transactional emails via Resend API (send.kokoromind.in).
 */
import { isPlaceholderSecret } from './fulfillment.js';

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getAppOrigin(env, requestUrl) {
  if (env.APP_ORIGIN && !isPlaceholderSecret(env.APP_ORIGIN)) {
    return env.APP_ORIGIN.replace(/\/+$/, '');
  }
  return requestUrl ? new URL(requestUrl).origin : 'https://kokoromind.in';
}

function getFromAddress(env) {
  if (env.RESEND_FROM && !isPlaceholderSecret(env.RESEND_FROM)) {
    return env.RESEND_FROM;
  }
  return 'Kokoromind <hello@send.kokoromind.in>';
}

function wrapEmailLayout({ title, intro, ctaLabel, ctaUrl, extraHtml, footerNote }) {
  return `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px 12px;background:#F1F7FE;font-family:Arial,Helvetica,sans-serif;color:#14215C;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#FFFFFF;border-radius:24px;border:1px solid #D5E3F4;overflow:hidden;">
    <tr>
      <td style="padding:28px 28px 16px;background:#DCEFFE;">
        <p style="margin:0 0 6px;font-size:13px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#46507C;">Kokoromind</p>
        <h1 style="margin:0;font-size:24px;line-height:1.2;color:#14215C;">${escapeHtml(title)}</h1>
      </td>
    </tr>
    <tr>
      <td style="padding:24px 28px 28px;font-size:16px;line-height:1.6;color:#14215C;">
        <p style="margin:0 0 18px;">${intro}</p>
        ${extraHtml || ''}
        <p style="margin:24px 0;">
          <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:14px 28px;background:#CF1468;color:#FFFFFF;text-decoration:none;font-weight:700;border-radius:999px;font-size:16px;">${escapeHtml(ctaLabel)}</a>
        </p>
        <p style="margin:0;font-size:14px;color:#46507C;word-break:break-all;">If the button doesn’t open, copy this link:<br>${escapeHtml(ctaUrl)}</p>
        ${footerNote ? `<p style="margin:20px 0 0;padding-top:16px;border-top:1px solid #D5E3F4;font-size:14px;color:#46507C;">${footerNote}</p>` : ''}
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function logNotification(env, { orderId = null, userId = null, channel, status, providerId = null, errorMessage = null }) {
  try {
    await env.DB.prepare(
      `INSERT INTO notifications (id, order_id, user_id, channel, status, provider_id, error_message)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(crypto.randomUUID(), orderId, userId, channel, status, providerId, errorMessage)
      .run();
  } catch {
    // Logging should never abort a request
  }
}

async function sendViaResend(env, { to, subject, html, text, orderId = null, userId = null }) {
  if (isPlaceholderSecret(env.RESEND_API_KEY)) {
    await logNotification(env, {
      orderId,
      userId,
      channel: 'email',
      status: 'skipped',
      errorMessage: 'RESEND_API_KEY not configured',
    });
    return { status: 'skipped' };
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        from: getFromAddress(env),
        to: [to],
        reply_to: 'kokoromind.info@gmail.com',
        subject,
        html,
        text,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg = data?.message || `Resend HTTP ${res.status}`;
      await logNotification(env, {
        orderId,
        userId,
        channel: 'email',
        status: 'failed',
        errorMessage: errMsg,
      });
      return { status: 'failed', error: errMsg };
    }

    await logNotification(env, {
      orderId,
      userId,
      channel: 'email',
      status: 'sent',
      providerId: data?.id || null,
    });
    return { status: 'sent', id: data?.id || null };
  } catch (err) {
    await logNotification(env, {
      orderId,
      userId,
      channel: 'email',
      status: 'failed',
      errorMessage: err.message,
    });
    return { status: 'failed', error: err.message };
  }
}

export async function sendPurchaseEmail(env, { user, pack, orderRow, token, purpose, requestUrl }) {
  const origin = getAppOrigin(env, requestUrl);
  const amountInr = (orderRow.amount_paise / 100).toFixed(0);
  const loginUrl = `${origin}/login/`;
  const actionUrl =
    purpose === 'setup'
      ? `${origin}/reset-password/?token=${encodeURIComponent(token)}`
      : `${origin}/api/auth/magic?token=${encodeURIComponent(token)}`;
  const actionLabel =
    purpose === 'setup' ? 'Set your password & open courses' : 'Open your courses';

  const communityUrl =
    env.WHATSAPP_COMMUNITY_INVITE_URL &&
    !isPlaceholderSecret(env.WHATSAPP_COMMUNITY_INVITE_URL)
      ? env.WHATSAPP_COMMUNITY_INVITE_URL.trim()
      : '';

  const communityHtml = communityUrl
    ? `<div style="margin:18px 0;padding:14px 16px;background:#FFF1C4;border-radius:16px;">
         <strong>Join our Parent WhatsApp Community:</strong><br>
         <a href="${escapeHtml(communityUrl)}" style="color:#14215C;font-weight:700;">Tap here to join the Kokoromind community →</a>
       </div>`
    : '';

  const html = wrapEmailLayout({
    title: `Your ${pack.title} is ready!`,
    intro: `Hi ${escapeHtml(user.name)}, thank you for enrolling in <strong>Kokoromind (${escapeHtml(pack.title)})</strong>. Your 12-month access is active immediately.`,
    extraHtml: `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F1F7FE;border-radius:14px;padding:14px 16px;margin-bottom:16px;font-size:15px;">
        <tr><td><strong>Order ID:</strong> ${escapeHtml(orderRow.razorpay_order_id)}</td></tr>
        <tr><td><strong>Amount paid:</strong> ₹${escapeHtml(amountInr)}</td></tr>
        <tr><td><strong>Login email:</strong> ${escapeHtml(user.email)}</td></tr>
        <tr><td><strong>Login page:</strong> <a href="${escapeHtml(loginUrl)}" style="color:#14215C;">${escapeHtml(loginUrl)}</a></td></tr>
      </table>
      ${communityHtml}
    `,
    ctaLabel: actionLabel,
    ctaUrl: actionUrl,
    footerNote:
      'Your single-use setup link is valid for 24 hours. You can sign in on up to 2 devices at a time (e.g., your phone and your child’s tablet). Need help? Reply to this email or write to kokoromind.info@gmail.com.',
  });

  const text = [
    `Hi ${user.name},`,
    '',
    `Thank you for enrolling in Kokoromind (${pack.title})!`,
    `Order ID: ${orderRow.razorpay_order_id}`,
    `Amount paid: INR ${amountInr}`,
    `Login email: ${user.email}`,
    '',
    `${actionLabel}: ${actionUrl}`,
    `Login anytime at: ${loginUrl}`,
    communityUrl ? `Join Parent WhatsApp Community: ${communityUrl}` : '',
    '',
    'Need help? Email kokoromind.info@gmail.com',
  ]
    .filter(Boolean)
    .join('\n');

  return sendViaResend(env, {
    to: user.email,
    subject: `Welcome to Kokoromind — Your ${pack.title} access is ready`,
    html,
    text,
    orderId: orderRow.id,
    userId: user.id,
  });
}

export async function sendPasswordResetEmail(env, { user, resetToken, requestUrl }) {
  const origin = getAppOrigin(env, requestUrl);
  const resetUrl = `${origin}/reset-password/?token=${encodeURIComponent(resetToken)}`;

  const html = wrapEmailLayout({
    title: 'Reset your password',
    intro: `Hi ${escapeHtml(user.name)}, we received a request to set or reset the password for your Kokoromind account (<strong>${escapeHtml(user.email)}</strong>).`,
    ctaLabel: 'Set a new password',
    ctaUrl: resetUrl,
    footerNote:
      'This link expires in 1 hour. If you did not ask for this, you can safely ignore this email.',
  });

  const text = [
    `Hi ${user.name},`,
    '',
    'Use this link within 1 hour to set or reset your Kokoromind password:',
    resetUrl,
    '',
    'If you did not request this, you can ignore this email.',
  ].join('\n');

  return sendViaResend(env, {
    to: user.email,
    subject: 'Reset your Kokoromind password',
    html,
    text,
    userId: user.id,
  });
}
