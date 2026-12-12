/**
 * Automated WhatsApp transactional notifications via Meta WhatsApp Cloud API.
 * Uses a pre-approved Utility template (no third-party BSP fees).
 */
import { isPlaceholderSecret } from './fulfillment.js';
import { logNotification } from './notifications.js';

export function isWhatsAppConfigured(env) {
  return (
    !isPlaceholderSecret(env.WA_PHONE_NUMBER_ID) &&
    !isPlaceholderSecret(env.WA_ACCESS_TOKEN) &&
    !isPlaceholderSecret(env.WA_TEMPLATE_NAME)
  );
}

function getAppOrigin(env, requestUrl) {
  if (env.APP_ORIGIN && !isPlaceholderSecret(env.APP_ORIGIN)) {
    return env.APP_ORIGIN.replace(/\/+$/, '');
  }
  return requestUrl ? new URL(requestUrl).origin : 'https://kokoromind.in';
}

/**
 * Sends a Utility template message to the parent's WhatsApp-enabled phone number.
 * Template parameters (in order):
 *   {{1}} Parent name
 *   {{2}} Pack title (e.g. "Starter Pack")
 *   {{3}} Course login URL (or setup URL)
 *   {{4}} Optional WhatsApp Community invite URL (if WA_INCLUDE_COMMUNITY_PARAM=true)
 */
export async function sendPurchaseWhatsApp(
  env,
  { user, pack, orderRow, token, purpose, requestUrl }
) {
  if (!isWhatsAppConfigured(env)) {
    await logNotification(env, {
      orderId: orderRow.id,
      userId: user.id,
      channel: 'whatsapp',
      status: 'skipped',
      errorMessage: 'WhatsApp Cloud API credentials or template not configured',
    });
    return { status: 'skipped' };
  }

  const origin = getAppOrigin(env, requestUrl);
  const accessUrl =
    purpose === 'setup' && token
      ? `${origin}/reset-password/?token=${encodeURIComponent(token)}`
      : `${origin}/login/`;

  const toNumber = String(user.phone || '').replace(/[^\d]/g, '');
  if (toNumber.length < 8) {
    await logNotification(env, {
      orderId: orderRow.id,
      userId: user.id,
      channel: 'whatsapp',
      status: 'failed',
      errorMessage: 'Invalid recipient phone format for WhatsApp API',
    });
    return { status: 'failed', error: 'Invalid recipient phone' };
  }

  const parameters = [
    { type: 'text', text: user.name },
    { type: 'text', text: pack.title },
    { type: 'text', text: accessUrl },
  ];

  const communityUrl =
    env.WHATSAPP_COMMUNITY_INVITE_URL &&
    !isPlaceholderSecret(env.WHATSAPP_COMMUNITY_INVITE_URL)
      ? env.WHATSAPP_COMMUNITY_INVITE_URL.trim()
      : '';

  if (
    String(env.WA_INCLUDE_COMMUNITY_PARAM || '').toLowerCase() === 'true' &&
    communityUrl
  ) {
    parameters.push({ type: 'text', text: communityUrl });
  }

  const graphUrl = `https://graph.facebook.com/v21.0/${encodeURIComponent(
    env.WA_PHONE_NUMBER_ID.trim()
  )}/messages`;

  try {
    const res = await fetch(graphUrl, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.WA_ACCESS_TOKEN.trim()}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: toNumber,
        type: 'template',
        template: {
          name: env.WA_TEMPLATE_NAME.trim(),
          language: { code: (env.WA_TEMPLATE_LANG || 'en').trim() },
          components: [{ type: 'body', parameters }],
        },
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg = data?.error?.message || `Meta Graph HTTP ${res.status}`;
      await logNotification(env, {
        orderId: orderRow.id,
        userId: user.id,
        channel: 'whatsapp',
        status: 'failed',
        errorMessage: errMsg,
      });
      return { status: 'failed', error: errMsg };
    }

    const msgId = data?.messages?.[0]?.id || null;
    await logNotification(env, {
      orderId: orderRow.id,
      userId: user.id,
      channel: 'whatsapp',
      status: 'sent',
      providerId: msgId,
    });
    return { status: 'sent', id: msgId };
  } catch (err) {
    await logNotification(env, {
      orderId: orderRow.id,
      userId: user.id,
      channel: 'whatsapp',
      status: 'failed',
      errorMessage: err.message,
    });
    return { status: 'failed', error: err.message };
  }
}
