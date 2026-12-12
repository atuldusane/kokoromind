/**
 * Kokoromind Cloudflare Worker
 * Serves /api/* endpoints backed by D1 + R2 and delegates static pages to ASSETS.
 */
import {
  hashPassword,
  hmacSha256Hex,
  randomToken,
  sha256Hex,
  timingSafeEqualHex,
  verifyPassword,
} from './lib/crypto.js';
import {
  buildSessionCookie,
  clearSessionCookie,
  createSession,
  getAuthenticatedSession,
  revokeSessionFromRequest,
} from './lib/session.js';
import {
  fulfillPaidOrder,
  isPlaceholderSecret,
  normalizeEmail,
  normalizePhone,
} from './lib/fulfillment.js';
import { sendPasswordResetEmail, sendPurchaseEmail } from './lib/email.js';
import {
  formatMoney,
  getPackPriceForRegion,
  isInternationalCheckoutEnabled,
  resolveRegionCatalog,
} from './lib/pricing.js';
import { isWhatsAppConfigured, sendPurchaseWhatsApp } from './lib/whatsapp.js';

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
};

const MATERIAL_COLUMN_BY_TYPE = {
  worksheet: 'worksheet_r2_key',
  takeaway: 'takeaway_r2_key',
  materials: 'materials_r2_key',
};

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function parseMaterialsList(raw) {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function createRazorpayOrder(env, { amountPaise, currency = 'INR', receipt, notes }) {
  if (isPlaceholderSecret(env.RAZORPAY_KEY_ID) || isPlaceholderSecret(env.RAZORPAY_KEY_SECRET)) {
    return {
      ok: false,
      status: 503,
      code: 'RAZORPAY_NOT_CONFIGURED',
      error:
        'Razorpay Test/Live API keys are not configured yet. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to .dev.vars.',
    };
  }

  const authHeader = `Basic ${btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`)}`;
  try {
    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        authorization: authHeader,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency,
        receipt,
        notes,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data?.id) {
      return {
        ok: false,
        status: 502,
        error: data?.error?.description || 'Could not create Razorpay order.',
      };
    }
    return { ok: true, order: data };
  } catch {
    return {
      ok: false,
      status: 502,
      error: 'Failed to reach Razorpay Orders API.',
    };
  }
}

async function handleHealth(env) {
  try {
    const row = await env.DB.prepare('SELECT COUNT(*) AS pack_count FROM packs').first();
    return json({
      ok: true,
      service: 'kokoromind-worker',
      database: 'connected',
      r2_configured: Boolean(env.MATERIALS_BUCKET),
      pack_count: row?.pack_count ?? 0,
      razorpay_configured:
        !isPlaceholderSecret(env.RAZORPAY_KEY_ID) &&
        !isPlaceholderSecret(env.RAZORPAY_KEY_SECRET),
      webhook_configured: !isPlaceholderSecret(env.RAZORPAY_WEBHOOK_SECRET),
      resend_configured: !isPlaceholderSecret(env.RESEND_API_KEY),
      whatsapp_configured: isWhatsAppConfigured(env),
      international_checkout_enabled: isInternationalCheckoutEnabled(env),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return json({ ok: false, error: 'Database unavailable', detail: err.message }, 500);
  }
}

async function handleGetPacks(request, env) {
  const url = new URL(request.url);
  const { region, intlEnabled, entry } = resolveRegionCatalog(env, url.searchParams.get('region'));
  const { results } = await env.DB.prepare(
    'SELECT id, title, price_inr_paise, was_inr_paise, workshop_count, access_months FROM packs ORDER BY sort_order ASC'
  ).all();

  return json({
    ok: true,
    region,
    currency: entry.cur,
    currency_sign: entry.sign,
    international_checkout_enabled: intlEnabled,
    packs: results.map((p) => {
      const priced = getPackPriceForRegion(env, p.id, region);
      return {
        id: p.id,
        title: p.title,
        price: priced ? priced.amount_major : p.price_inr_paise / 100,
        price_minor: priced ? priced.amount_minor : p.price_inr_paise,
        was_price: priced?.was_major ?? null,
        currency: priced ? priced.currency : 'INR',
        sign: priced ? priced.sign : '₹',
        price_inr: p.price_inr_paise / 100,
        price_inr_paise: p.price_inr_paise,
        was_inr: p.was_inr_paise / 100,
        workshop_count: p.workshop_count,
        access_months: p.access_months,
      };
    }),
  });
}

async function handleCreateOrder(request, env) {
  const body = await readJson(request);
  if (!body) return json({ ok: false, error: 'Invalid JSON request body.' }, 400);

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = normalizeEmail(body.email);
  const phone = normalizePhone(body.phone);
  const packId = typeof body.pack_id === 'string' ? body.pack_id.trim() : '';

  if (name.length < 2 || name.length > 100) {
    return json({ ok: false, error: 'Please enter a valid full name.' }, 400);
  }
  if (!email) {
    return json({ ok: false, error: 'Please enter a valid email address.' }, 400);
  }
  if (!phone) {
    return json({ ok: false, error: 'Please enter a valid WhatsApp mobile number.' }, 400);
  }

  const pack = await env.DB.prepare(
    'SELECT id, title, price_inr_paise FROM packs WHERE id = ?'
  )
    .bind(packId)
    .first();

  if (!pack) {
    return json({ ok: false, error: 'Selected course pack was not found.' }, 400);
  }

  const regionalPrice = getPackPriceForRegion(env, pack.id, body.region);
  const chargeAmount = regionalPrice ? regionalPrice.amount_minor : pack.price_inr_paise;
  const chargeCurrency = regionalPrice ? regionalPrice.currency : 'INR';

  const orderId = crypto.randomUUID();
  const rzp = await createRazorpayOrder(env, {
    amountPaise: chargeAmount,
    currency: chargeCurrency,
    receipt: orderId,
    notes: {
      kokoromind_order_id: orderId,
      pack_id: pack.id,
      region: regionalPrice?.region || 'in',
      customer_email: email,
      customer_phone: phone,
    },
  });

  if (!rzp.ok) {
    return json(
      { ok: false, code: rzp.code, error: rzp.error },
      rzp.status
    );
  }

  await env.DB.prepare(
    `INSERT INTO orders (
      id, pack_id, razorpay_order_id, amount_paise, currency,
      status, customer_name, customer_email, customer_phone
    ) VALUES (?, ?, ?, ?, ?, 'created', ?, ?, ?)`
  )
    .bind(orderId, pack.id, rzp.order.id, chargeAmount, chargeCurrency, name, email, phone)
    .run();

  return json({
    ok: true,
    razorpay_key_id: env.RAZORPAY_KEY_ID,
    order: {
      id: orderId,
      razorpay_order_id: rzp.order.id,
      amount_paise: chargeAmount,
      currency: chargeCurrency,
      region: regionalPrice?.region || 'in',
      pack_id: pack.id,
      pack_title: pack.title,
    },
    prefill: { name, email, contact: phone },
  });
}

async function handleVerifyCheckout(request, env) {
  const body = await readJson(request);
  if (!body) return json({ ok: false, error: 'Invalid JSON request body.' }, 400);

  const razorpayOrderId = typeof body.razorpay_order_id === 'string' ? body.razorpay_order_id.trim() : '';
  const razorpayPaymentId = typeof body.razorpay_payment_id === 'string' ? body.razorpay_payment_id.trim() : '';
  const razorpaySignature = typeof body.razorpay_signature === 'string' ? body.razorpay_signature.trim() : '';

  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    return json({ ok: false, error: 'Missing Razorpay payment verification fields.' }, 400);
  }

  if (isPlaceholderSecret(env.RAZORPAY_KEY_SECRET)) {
    return json({ ok: false, error: 'Razorpay key secret is not configured.' }, 503);
  }

  const orderRow = await env.DB.prepare('SELECT * FROM orders WHERE razorpay_order_id = ?')
    .bind(razorpayOrderId)
    .first();

  if (!orderRow) {
    return json({ ok: false, error: 'Order not found.' }, 404);
  }

  const expectedSignature = await hmacSha256Hex(
    env.RAZORPAY_KEY_SECRET,
    `${razorpayOrderId}|${razorpayPaymentId}`
  );

  if (!timingSafeEqualHex(expectedSignature, razorpaySignature)) {
    return json({ ok: false, error: 'Invalid Razorpay payment signature.' }, 400);
  }

  const fulfillment = await fulfillPaidOrder(env, {
    orderRow,
    razorpayPaymentId,
  });

  const pack =
    fulfillment.pack ||
    (await env.DB.prepare('SELECT id, title FROM packs WHERE id = ?')
      .bind(orderRow.pack_id)
      .first());

  let emailResult = { status: 'skipped' };
  let whatsappResult = { status: 'skipped' };
  if (!fulfillment.alreadyFulfilled && fulfillment.user && fulfillment.setupToken) {
    const notifyCtx = {
      user: fulfillment.user,
      pack,
      orderRow,
      token: fulfillment.setupToken,
      purpose: fulfillment.purpose,
      requestUrl: request.url,
    };
    [emailResult, whatsappResult] = await Promise.all([
      sendPurchaseEmail(env, notifyCtx),
      sendPurchaseWhatsApp(env, notifyCtx),
    ]);
  }

  const session = await createSession(env, fulfillment.userId, request);
  const setupUrl =
    fulfillment.purpose === 'setup' && fulfillment.setupToken
      ? `/reset-password/?token=${encodeURIComponent(fulfillment.setupToken)}`
      : null;

  return json(
    {
      ok: true,
      status: 'paid',
      already_fulfilled: fulfillment.alreadyFulfilled,
      order_id: orderRow.id,
      pack_id: orderRow.pack_id,
      pack_title: pack?.title || orderRow.pack_id,
      user: {
        name: fulfillment.user?.name || orderRow.customer_name,
        email: fulfillment.user?.email || orderRow.customer_email,
      },
      needs_password_setup: !fulfillment.user?.password_hash,
      setup_url: setupUrl,
      email_status: emailResult.status,
      whatsapp_status: whatsappResult.status,
      redirect_url: '/dashboard/',
    },
    200,
    { 'set-cookie': buildSessionCookie(session.rawToken, request.url) }
  );
}

async function handleRazorpayWebhook(request, env) {
  if (isPlaceholderSecret(env.RAZORPAY_WEBHOOK_SECRET)) {
    return json({ ok: false, error: 'Razorpay webhook secret is not configured.' }, 503);
  }

  const signature = request.headers.get('x-razorpay-signature') || '';
  const rawBody = await request.text();

  const expectedSignature = await hmacSha256Hex(env.RAZORPAY_WEBHOOK_SECRET, rawBody);
  if (!timingSafeEqualHex(expectedSignature, signature)) {
    return json({ ok: false, error: 'Invalid webhook signature.' }, 401);
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json({ ok: false, error: 'Invalid JSON payload.' }, 400);
  }

  const eventType = payload?.event || 'unknown';
  const paymentEntity = payload?.payload?.payment?.entity;
  const orderEntity = payload?.payload?.order?.entity;
  const headerEventId = request.headers.get('x-razorpay-event-id');
  const eventId =
    headerEventId ||
    `${eventType}:${paymentEntity?.id || orderEntity?.id || crypto.randomUUID()}`;

  const insertEvent = await env.DB.prepare(
    `INSERT INTO webhook_events (event_id, event_type)
     VALUES (?, ?)
     ON CONFLICT(event_id) DO NOTHING`
  )
    .bind(eventId, eventType)
    .run();

  if ((insertEvent.meta?.changes || 0) === 0) {
    return json({ ok: true, duplicate: true, event_id: eventId });
  }

  if (eventType !== 'payment.captured' && eventType !== 'order.paid') {
    return json({ ok: true, ignored: eventType });
  }

  const razorpayOrderId = paymentEntity?.order_id || orderEntity?.id;
  const razorpayPaymentId = paymentEntity?.id || null;
  const amount = paymentEntity?.amount ?? orderEntity?.amount;
  const currency = paymentEntity?.currency ?? orderEntity?.currency;

  if (!razorpayOrderId) {
    return json({ ok: true, ignored: 'missing_order_id' });
  }

  const orderRow = await env.DB.prepare('SELECT * FROM orders WHERE razorpay_order_id = ?')
    .bind(razorpayOrderId)
    .first();

  if (!orderRow) {
    return json({ ok: true, ignored: 'unknown_order' });
  }

  if (amount !== orderRow.amount_paise || currency !== orderRow.currency) {
    return json(
      { ok: false, error: 'Payment amount or currency mismatch against order.' },
      400
    );
  }

  const fulfillment = await fulfillPaidOrder(env, {
    orderRow,
    razorpayPaymentId,
  });

  if (!fulfillment.alreadyFulfilled && fulfillment.user && fulfillment.setupToken) {
    const notifyCtx = {
      user: fulfillment.user,
      pack: fulfillment.pack,
      orderRow,
      token: fulfillment.setupToken,
      purpose: fulfillment.purpose,
      requestUrl: request.url,
    };
    await Promise.all([
      sendPurchaseEmail(env, notifyCtx),
      sendPurchaseWhatsApp(env, notifyCtx),
    ]);
  }

  return json({
    ok: true,
    processed: true,
    already_fulfilled: fulfillment.alreadyFulfilled,
    order_id: orderRow.id,
  });
}

async function handleAuthMe(request, env) {
  const auth = await getAuthenticatedSession(request, env);
  if (auth.status !== 'ok') {
    return json(
      {
        ok: false,
        authenticated: false,
        reason: auth.status,
        error: auth.message || 'Please log in to continue.',
      },
      401
    );
  }

  const activeRow = await env.DB.prepare(
    `SELECT COUNT(*) AS count
     FROM sessions
     WHERE user_id = ? AND revoked_at IS NULL AND expires_at > datetime('now')`
  )
    .bind(auth.user.id)
    .first();

  return json({
    ok: true,
    authenticated: true,
    user: auth.user,
    session: auth.session,
    active_sessions: activeRow?.count || 1,
  });
}

async function handleAuthLogin(request, env) {
  const body = await readJson(request);
  if (!body) return json({ ok: false, error: 'Invalid JSON request body.' }, 400);

  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';

  if (!email || !password) {
    return json({ ok: false, error: 'Please enter both email and password.' }, 400);
  }

  const user = await env.DB.prepare(
    'SELECT id, name, email, password_hash FROM users WHERE email = ?'
  )
    .bind(email)
    .first();

  if (!user) {
    return json({ ok: false, error: 'Invalid email or password.' }, 401);
  }

  if (!user.password_hash) {
    return json(
      {
        ok: false,
        code: 'PASSWORD_NOT_SET',
        error:
          'You have not set a password yet. Click "Forgot or set password" below to get a setup link by email.',
      },
      401
    );
  }

  const valid = await verifyPassword(password, user.password_hash);
  if (!valid) {
    return json({ ok: false, error: 'Invalid email or password.' }, 401);
  }

  const session = await createSession(env, user.id, request);
  return json(
    {
      ok: true,
      user: { id: user.id, name: user.name, email: user.email },
      evicted_count: session.evictedCount,
      redirect_url: '/dashboard/',
    },
    200,
    { 'set-cookie': buildSessionCookie(session.rawToken, request.url) }
  );
}

async function handleAuthLogout(request, env) {
  await revokeSessionFromRequest(request, env);
  return json({ ok: true }, 200, { 'set-cookie': clearSessionCookie(request.url) });
}

async function handleForgotPassword(request, env) {
  const body = await readJson(request);
  if (!body) return json({ ok: false, error: 'Invalid JSON request body.' }, 400);

  const email = normalizeEmail(body.email);
  if (!email) {
    return json({ ok: false, error: 'Please enter a valid email address.' }, 400);
  }

  const user = await env.DB.prepare('SELECT id, name, email FROM users WHERE email = ?')
    .bind(email)
    .first();

  let emailStatus = 'skipped';
  if (user) {
    const rawToken = randomToken(32);
    const tokenHash = await sha256Hex(rawToken);
    await env.DB.prepare(
      `INSERT INTO auth_tokens (id, token_hash, user_id, purpose, expires_at)
       VALUES (?, ?, ?, 'reset', datetime('now', '+1 hour'))`
    )
      .bind(crypto.randomUUID(), tokenHash, user.id)
      .run();

    const sent = await sendPasswordResetEmail(env, {
      user,
      resetToken: rawToken,
      requestUrl: request.url,
    });
    emailStatus = sent.status;
  }

  return json({
    ok: true,
    email_status: emailStatus,
    message:
      'If an account exists for that email address, we have sent a password setup/reset link.',
  });
}

async function handleResetPassword(request, env) {
  const body = await readJson(request);
  if (!body) return json({ ok: false, error: 'Invalid JSON request body.' }, 400);

  const token = typeof body.token === 'string' ? body.token.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!token) {
    return json({ ok: false, error: 'Reset link token is missing.' }, 400);
  }
  if (password.length < 8 || password.length > 128) {
    return json(
      { ok: false, error: 'Password must be between 8 and 128 characters.' },
      400
    );
  }

  const tokenHash = await sha256Hex(token);
  const tokenRow = await env.DB.prepare(
    `SELECT id, user_id
     FROM auth_tokens
     WHERE token_hash = ?
       AND used_at IS NULL
       AND expires_at > datetime('now')
       AND purpose IN ('setup', 'reset')`
  )
    .bind(tokenHash)
    .first();

  if (!tokenRow) {
    return json(
      {
        ok: false,
        error: 'This link has expired or has already been used. Please request a new one.',
      },
      400
    );
  }

  const claim = await env.DB.prepare(
    `UPDATE auth_tokens
     SET used_at = datetime('now')
     WHERE id = ? AND used_at IS NULL`
  )
    .bind(tokenRow.id)
    .run();

  if ((claim.meta?.changes || 0) === 0) {
    return json({ ok: false, error: 'This link has already been used.' }, 400);
  }

  const passwordHash = await hashPassword(password);
  await env.DB.prepare(
    `UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`
  )
    .bind(passwordHash, tokenRow.user_id)
    .run();

  const user = await env.DB.prepare('SELECT id, name, email FROM users WHERE id = ?')
    .bind(tokenRow.user_id)
    .first();

  const session = await createSession(env, tokenRow.user_id, request);
  return json(
    {
      ok: true,
      user,
      redirect_url: '/dashboard/',
    },
    200,
    { 'set-cookie': buildSessionCookie(session.rawToken, request.url) }
  );
}

async function handleMagicLogin(request, env) {
  const url = new URL(request.url);
  const token = (url.searchParams.get('token') || '').trim();
  if (!token) {
    return Response.redirect(`${url.origin}/login/?reason=invalid_link`, 302);
  }

  const tokenHash = await sha256Hex(token);
  const tokenRow = await env.DB.prepare(
    `SELECT id, user_id
     FROM auth_tokens
     WHERE token_hash = ?
       AND used_at IS NULL
       AND expires_at > datetime('now')
       AND purpose = 'magic'`
  )
    .bind(tokenHash)
    .first();

  if (!tokenRow) {
    return Response.redirect(`${url.origin}/login/?reason=expired_link`, 302);
  }

  const claim = await env.DB.prepare(
    `UPDATE auth_tokens SET used_at = datetime('now') WHERE id = ? AND used_at IS NULL`
  )
    .bind(tokenRow.id)
    .run();

  if ((claim.meta?.changes || 0) === 0) {
    return Response.redirect(`${url.origin}/login/?reason=expired_link`, 302);
  }

  const session = await createSession(env, tokenRow.user_id, request);
  return new Response(null, {
    status: 302,
    headers: {
      location: `${url.origin}/dashboard/`,
      'set-cookie': buildSessionCookie(session.rawToken, request.url),
      'cache-control': 'no-store',
    },
  });
}

async function getUserEntitlementSummary(env, userId) {
  const { results: entitlements } = await env.DB.prepare(
    `SELECT e.pack_id, e.starts_at, e.expires_at,
            p.title, p.price_inr_paise, p.workshop_count, p.sort_order
     FROM entitlements e
     JOIN packs p ON p.id = e.pack_id
     WHERE e.user_id = ? AND e.expires_at > datetime('now')
     ORDER BY p.sort_order DESC`
  )
    .bind(userId)
    .all();

  const maxOwnedPaise = entitlements.reduce(
    (max, item) => Math.max(max, item.price_inr_paise || 0),
    0
  );
  const highestPack = entitlements[0] || null;
  return { entitlements, maxOwnedPaise, highestPack };
}

async function handleDashboard(request, env) {
  const auth = await getAuthenticatedSession(request, env);
  if (auth.status !== 'ok') {
    return json(
      {
        ok: false,
        reason: auth.status,
        error: auth.message || 'Please log in to access your courses.',
      },
      401
    );
  }

  const { entitlements, maxOwnedPaise, highestPack } = await getUserEntitlementSummary(
    env,
    auth.user.id
  );

  // All Level 1 workshops, joined ONLY with user's active entitlements (unlocked vs locked)
  const { results: allWorkshops } = await env.DB.prepare(
    `SELECT w.id, w.course_level, w.session_number, w.title, w.summary,
            w.youtube_video_id, w.materials_list,
            w.worksheet_r2_key, w.takeaway_r2_key, w.materials_r2_key,
            MAX(CASE WHEN e.id IS NOT NULL THEN 1 ELSE 0 END) AS is_unlocked
     FROM workshops w
     LEFT JOIN pack_workshops pw ON pw.workshop_id = w.id
     LEFT JOIN entitlements e
       ON e.pack_id = pw.pack_id
      AND e.user_id = ?
      AND e.expires_at > datetime('now')
     GROUP BY w.id
     ORDER BY w.session_number ASC`
  )
    .bind(auth.user.id)
    .all();

  // Only expose YouTube video IDs and material download endpoints for unlocked workshops
  const sessions = allWorkshops.map((w) => {
    const unlocked = Boolean(w.is_unlocked);
    if (!unlocked) {
      return {
        id: w.id,
        course_level: w.course_level,
        session_number: w.session_number,
        title: w.title,
        summary: w.summary,
        locked: true,
      };
    }

    return {
      id: w.id,
      course_level: w.course_level,
      session_number: w.session_number,
      title: w.title,
      summary: w.summary,
      locked: false,
      youtube_video_id: w.youtube_video_id,
      materials_list: parseMaterialsList(w.materials_list),
      attachments: {
        worksheet_url: w.worksheet_r2_key ? `/api/materials/${w.id}/worksheet` : null,
        takeaway_url: w.takeaway_r2_key ? `/api/materials/${w.id}/takeaway` : null,
        materials_url: w.materials_r2_key ? `/api/materials/${w.id}/materials` : null,
      },
    };
  });

  // Compute price-difference upgrade options if parent owns a pack below Full Bundle
  let upgrades = [];
  if (highestPack) {
    const { results: higherPacks } = await env.DB.prepare(
      `SELECT id, title, price_inr_paise, workshop_count
       FROM packs
       WHERE price_inr_paise > ?
       ORDER BY sort_order ASC`
    )
      .bind(maxOwnedPaise)
      .all();

    upgrades = higherPacks.map((p) => {
      const diffPaise = p.price_inr_paise - maxOwnedPaise;
      return {
        target_pack_id: p.id,
        title: p.title,
        full_price_inr: p.price_inr_paise / 100,
        upgrade_price_inr: diffPaise / 100,
        upgrade_price_paise: diffPaise,
        workshop_count: p.workshop_count,
      };
    });
  }

  const { results: orders } = await env.DB.prepare(
    `SELECT o.id, o.pack_id, p.title AS pack_title, o.upgrade_from_pack_id,
            o.razorpay_order_id, o.amount_paise, o.currency, o.status, o.created_at, o.paid_at
     FROM orders o
     JOIN packs p ON p.id = o.pack_id
     WHERE o.user_id = ?
     ORDER BY o.created_at DESC
     LIMIT 20`
  )
    .bind(auth.user.id)
    .all();

  const activeRow = await env.DB.prepare(
    `SELECT COUNT(*) AS count
     FROM sessions
     WHERE user_id = ? AND revoked_at IS NULL AND expires_at > datetime('now')`
  )
    .bind(auth.user.id)
    .first();

  const communityUrl =
    env.WHATSAPP_COMMUNITY_INVITE_URL &&
    !isPlaceholderSecret(env.WHATSAPP_COMMUNITY_INVITE_URL)
      ? env.WHATSAPP_COMMUNITY_INVITE_URL.trim()
      : null;

  return json({
    ok: true,
    user: auth.user,
    active_sessions: activeRow?.count || 1,
    max_sessions: Math.max(1, Number.parseInt(env.MAX_CONCURRENT_SESSIONS || '2', 10) || 2),
    entitlements: entitlements.map((e) => ({
      pack_id: e.pack_id,
      title: e.title,
      workshop_count: e.workshop_count,
      starts_at: e.starts_at,
      expires_at: e.expires_at,
    })),
    sessions,
    upgrades,
    orders: orders.map((o) => ({
      id: o.id,
      pack_id: o.pack_id,
      pack_title: o.pack_title,
      is_upgrade: Boolean(o.upgrade_from_pack_id),
      razorpay_order_id: o.razorpay_order_id,
      amount_inr: o.amount_paise / 100,
      amount_formatted: formatMoney(o.amount_paise, o.currency || 'INR'),
      currency: o.currency,
      status: o.status,
      paid_at: o.paid_at || o.created_at,
    })),
    whatsapp_community_url: communityUrl,
  });
}

async function handleCreateUpgradeOrder(request, env) {
  const auth = await getAuthenticatedSession(request, env);
  if (auth.status !== 'ok') {
    return json(
      { ok: false, reason: auth.status, error: auth.message || 'Please log in first.' },
      401
    );
  }

  const body = await readJson(request);
  const targetPackId = typeof body?.target_pack_id === 'string' ? body.target_pack_id.trim() : '';
  if (!targetPackId) {
    return json({ ok: false, error: 'Missing target_pack_id.' }, 400);
  }

  const { maxOwnedPaise, highestPack } = await getUserEntitlementSummary(env, auth.user.id);
  if (!highestPack) {
    return json({ ok: false, error: 'No active pack found to upgrade from.' }, 400);
  }

  const targetPack = await env.DB.prepare(
    'SELECT id, title, price_inr_paise FROM packs WHERE id = ?'
  )
    .bind(targetPackId)
    .first();

  if (!targetPack) {
    return json({ ok: false, error: 'Target course pack was not found.' }, 404);
  }
  if (targetPack.price_inr_paise <= maxOwnedPaise) {
    return json({ ok: false, error: 'You already own this pack or a higher tier.' }, 400);
  }

  const upgradePaise = targetPack.price_inr_paise - maxOwnedPaise;
  const orderId = crypto.randomUUID();
  const rzp = await createRazorpayOrder(env, {
    amountPaise: upgradePaise,
    currency: 'INR',
    receipt: orderId,
    notes: {
      kokoromind_order_id: orderId,
      pack_id: targetPack.id,
      upgrade_from_pack_id: highestPack.pack_id,
      customer_email: auth.user.email,
      customer_phone: auth.user.phone,
    },
  });

  if (!rzp.ok) {
    return json({ ok: false, code: rzp.code, error: rzp.error }, rzp.status);
  }

  await env.DB.prepare(
    `INSERT INTO orders (
      id, user_id, pack_id, upgrade_from_pack_id, razorpay_order_id,
      amount_paise, currency, status, customer_name, customer_email, customer_phone
    ) VALUES (?, ?, ?, ?, ?, ?, 'INR', 'created', ?, ?, ?)`
  )
    .bind(
      orderId,
      auth.user.id,
      targetPack.id,
      highestPack.pack_id,
      rzp.order.id,
      upgradePaise,
      auth.user.name,
      auth.user.email,
      auth.user.phone
    )
    .run();

  return json({
    ok: true,
    razorpay_key_id: env.RAZORPAY_KEY_ID,
    order: {
      id: orderId,
      razorpay_order_id: rzp.order.id,
      amount_paise: upgradePaise,
      currency: 'INR',
      pack_id: targetPack.id,
      pack_title: `Upgrade to ${targetPack.title}`,
    },
    prefill: {
      name: auth.user.name,
      email: auth.user.email,
      contact: auth.user.phone,
    },
  });
}

async function handleMaterialDownload(request, env, workshopId, type) {
  const column = MATERIAL_COLUMN_BY_TYPE[type];
  if (!column) {
    return json({ ok: false, error: 'Invalid attachment type.' }, 404);
  }

  const auth = await getAuthenticatedSession(request, env);
  if (auth.status !== 'ok') {
    if (request.headers.get('sec-fetch-mode') === 'navigate') {
      const origin = new URL(request.url).origin;
      return Response.redirect(`${origin}/login/?reason=${encodeURIComponent(auth.status)}`, 302);
    }
    return json(
      { ok: false, reason: auth.status, error: auth.message || 'Authentication required.' },
      401
    );
  }

  // Verify user has an active entitlement that includes this workshop
  const workshop = await env.DB.prepare(
    `SELECT w.id, w.title, w.${column} AS r2_key
     FROM workshops w
     JOIN pack_workshops pw ON pw.workshop_id = w.id
     JOIN entitlements e ON e.pack_id = pw.pack_id
     WHERE w.id = ?
       AND e.user_id = ?
       AND e.expires_at > datetime('now')
     LIMIT 1`
  )
    .bind(workshopId, auth.user.id)
    .first();

  if (!workshop) {
    return json(
      { ok: false, error: 'You do not have access to this workshop attachment.' },
      403
    );
  }

  if (!workshop.r2_key || !env.MATERIALS_BUCKET) {
    return json({ ok: false, error: 'Attachment is not configured yet.' }, 404);
  }

  const object = await env.MATERIALS_BUCKET.get(workshop.r2_key);
  if (!object) {
    return json(
      { ok: false, error: 'Attachment file has not been uploaded to R2 yet.' },
      404
    );
  }

  const safeSlug = workshop.id.replace(/[^a-z0-9_-]/gi, '');
  const disposition =
    new URL(request.url).searchParams.get('inline') === '1' ? 'inline' : 'attachment';

  return new Response(object.body, {
    status: 200,
    headers: {
      'content-type': object.httpMetadata?.contentType || 'application/pdf',
      'content-disposition': `${disposition}; filename="kokoromind-${safeSlug}-${type}.pdf"`,
      'cache-control': 'private, no-store',
      'x-robots-tag': 'noindex',
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      if (request.method === 'GET' && url.pathname === '/api/health') {
        return handleHealth(env);
      }
      if (request.method === 'GET' && url.pathname === '/api/packs') {
        return handleGetPacks(request, env);
      }
      if (request.method === 'POST' && url.pathname === '/api/checkout/create-order') {
        return handleCreateOrder(request, env);
      }
      if (request.method === 'POST' && url.pathname === '/api/checkout/verify') {
        return handleVerifyCheckout(request, env);
      }
      if (request.method === 'POST' && url.pathname === '/api/webhooks/razorpay') {
        return handleRazorpayWebhook(request, env);
      }
      if (request.method === 'GET' && url.pathname === '/api/auth/me') {
        return handleAuthMe(request, env);
      }
      if (request.method === 'POST' && url.pathname === '/api/auth/login') {
        return handleAuthLogin(request, env);
      }
      if (request.method === 'POST' && url.pathname === '/api/auth/logout') {
        return handleAuthLogout(request, env);
      }
      if (request.method === 'POST' && url.pathname === '/api/auth/forgot-password') {
        return handleForgotPassword(request, env);
      }
      if (request.method === 'POST' && url.pathname === '/api/auth/reset-password') {
        return handleResetPassword(request, env);
      }
      if (request.method === 'GET' && url.pathname === '/api/auth/magic') {
        return handleMagicLogin(request, env);
      }
      if (request.method === 'GET' && url.pathname === '/api/dashboard') {
        return handleDashboard(request, env);
      }
      if (request.method === 'POST' && url.pathname === '/api/upgrade/create-order') {
        return handleCreateUpgradeOrder(request, env);
      }

      const materialMatch = url.pathname.match(/^\/api\/materials\/([a-zA-Z0-9_-]+)\/(worksheet|takeaway|materials)$/);
      if (request.method === 'GET' && materialMatch) {
        return handleMaterialDownload(request, env, materialMatch[1], materialMatch[2]);
      }

      return json({ ok: false, error: 'Not found' }, 404);
    }

    return env.ASSETS.fetch(request);
  },
};
