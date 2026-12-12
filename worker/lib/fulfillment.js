/**
 * Input validation and atomic, idempotent Razorpay order fulfillment.
 */
import { randomToken, sha256Hex } from './crypto.js';

export function normalizeEmail(raw) {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  if (!email || email.length > 140 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

export function normalizePhone(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[\s\-()]/g, '');
  if (/^\d{10}$/.test(cleaned)) return `+91${cleaned}`;
  if (/^0\d{10}$/.test(cleaned)) return `+91${cleaned.slice(1)}`;
  if (/^91\d{10}$/.test(cleaned)) return `+${cleaned}`;
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) return cleaned;
  return null;
}

export function isPlaceholderSecret(value) {
  if (!value || typeof value !== 'string') return true;
  const trimmed = value.trim();
  return !trimmed || trimmed.includes('placeholder') || trimmed.startsWith('replace-');
}

/**
 * Atomically transitions an order to 'paid', upserts the parent user, grants the
 * course entitlement, and creates a one-time setup/login token.
 * Safe to call concurrently from both /api/checkout/verify and /api/webhooks/razorpay.
 */
export async function fulfillPaidOrder(env, { orderRow, razorpayPaymentId }) {
  // 1. Atomic idempotency guard on orders.status
  const updateOrder = await env.DB.prepare(
    `UPDATE orders
     SET status = 'paid',
         razorpay_payment_id = COALESCE(razorpay_payment_id, ?),
         paid_at = COALESCE(paid_at, datetime('now'))
     WHERE id = ? AND status != 'paid'`
  )
    .bind(razorpayPaymentId || null, orderRow.id)
    .run();

  if ((updateOrder.meta?.changes || 0) === 0) {
    // Already fulfilled by webhook or verify call
    const existing = await env.DB.prepare('SELECT user_id FROM orders WHERE id = ?')
      .bind(orderRow.id)
      .first();
    const user = existing?.user_id
      ? await env.DB.prepare('SELECT id, name, email, password_hash FROM users WHERE id = ?')
          .bind(existing.user_id)
          .first()
      : null;
    return {
      alreadyFulfilled: true,
      userId: user?.id || null,
      user,
      setupToken: null,
    };
  }

  // 2. Upsert parent account by lowercase email
  const newUserId = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO users (id, name, email, phone)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET
       name = excluded.name,
       phone = excluded.phone,
       updated_at = datetime('now')`
  )
    .bind(newUserId, orderRow.customer_name, orderRow.customer_email, orderRow.customer_phone)
    .run();

  const user = await env.DB.prepare(
    'SELECT id, name, email, phone, password_hash FROM users WHERE email = ?'
  )
    .bind(orderRow.customer_email)
    .first();

  // 3. Link order to user
  await env.DB.prepare('UPDATE orders SET user_id = ? WHERE id = ?')
    .bind(user.id, orderRow.id)
    .run();

  // 4. Grant or extend entitlement for the purchased pack
  const pack = await env.DB.prepare('SELECT id, title, access_months FROM packs WHERE id = ?')
    .bind(orderRow.pack_id)
    .first();
  const months = pack?.access_months || 12;

  await env.DB.prepare(
    `INSERT INTO entitlements (id, user_id, pack_id, order_id, starts_at, expires_at)
     VALUES (?, ?, ?, ?, datetime('now'), datetime('now', '+' || ? || ' months'))
     ON CONFLICT(user_id, pack_id) DO UPDATE SET
       order_id = excluded.order_id,
       expires_at = CASE
         WHEN excluded.expires_at > entitlements.expires_at THEN excluded.expires_at
         ELSE entitlements.expires_at
       END`
  )
    .bind(crypto.randomUUID(), user.id, orderRow.pack_id, orderRow.id, String(months))
    .run();

  // 5. Generate one-time auth token (setup if no password yet, magic if returning parent)
  const purpose = user.password_hash ? 'magic' : 'setup';
  const rawToken = randomToken(32);
  const tokenHash = await sha256Hex(rawToken);
  await env.DB.prepare(
    `INSERT INTO auth_tokens (id, token_hash, user_id, purpose, expires_at)
     VALUES (?, ?, ?, ?, datetime('now', '+24 hours'))`
  )
    .bind(crypto.randomUUID(), tokenHash, user.id, purpose)
    .run();

  return {
    alreadyFulfilled: false,
    userId: user.id,
    user,
    pack,
    purpose,
    setupToken: rawToken,
  };
}
