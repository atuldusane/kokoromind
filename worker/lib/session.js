/**
 * Session management with 2-device concurrent limit and soft abuse detection.
 */
import { randomToken, sha256Hex } from './crypto.js';

export const SESSION_COOKIE_NAME = 'km_session';
const SESSION_TTL_DAYS = 30;

export function parseCookies(cookieHeader) {
  const map = {};
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) map[key] = decodeURIComponent(val);
  }
  return map;
}

export function buildSessionCookie(rawToken, requestUrl) {
  const isHttps = new URL(requestUrl).protocol === 'https:';
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_DAYS * 86400}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

export function clearSessionCookie(requestUrl) {
  const isHttps = new URL(requestUrl).protocol === 'https:';
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

export function describeDevice(userAgent = '') {
  const ua = userAgent.toLowerCase();
  const os = /iphone|ipad|ipod/.test(ua)
    ? 'iOS'
    : /android/.test(ua)
      ? 'Android'
      : /mac os/.test(ua)
        ? 'Mac'
        : /windows/.test(ua)
          ? 'Windows'
          : 'Device';
  const browser = /edg\//.test(ua)
    ? 'Edge'
    : /chrome\//.test(ua) && !/edg\//.test(ua)
      ? 'Chrome'
      : /safari\//.test(ua) && !/chrome\//.test(ua)
        ? 'Safari'
        : /firefox\//.test(ua)
          ? 'Firefox'
          : 'Browser';
  return `${os} · ${browser}`;
}

/**
 * Creates a new session while enforcing MAX_CONCURRENT_SESSIONS (default 2).
 * Evicts the oldest active session(s) when limit is exceeded and performs
 * soft abuse detection without IP-locking.
 */
export async function createSession(env, userId, request) {
  const maxSessions = Math.max(1, Number.parseInt(env.MAX_CONCURRENT_SESSIONS || '2', 10) || 2);
  const ua = request.headers.get('user-agent') || '';
  const deviceLabel = describeDevice(ua);
  const clientDeviceId = request.headers.get('x-device-id') || ua.slice(0, 120);
  const deviceFingerprint = await sha256Hex(`${userId}:${clientDeviceId}`);

  // Active sessions for this user, newest first (rowid breaks same-second ties)
  const { results: active } = await env.DB.prepare(
    `SELECT id, last_seen_at
     FROM sessions
     WHERE user_id = ? AND revoked_at IS NULL AND expires_at > datetime('now')
     ORDER BY last_seen_at DESC, rowid DESC`
  )
    .bind(userId)
    .all();

  let evictedCount = 0;
  if (active.length >= maxSessions) {
    const toRevoke = active.slice(maxSessions - 1);
    for (const s of toRevoke) {
      await env.DB.prepare(
        `UPDATE sessions
         SET revoked_at = datetime('now'), revoke_reason = 'device_limit_exceeded'
         WHERE id = ? AND revoked_at IS NULL`
      )
        .bind(s.id)
        .run();
      evictedCount += 1;
    }
  }

  const rawToken = randomToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const sessionId = crypto.randomUUID();

  await env.DB.prepare(
    `INSERT INTO sessions (id, token_hash, user_id, device_fingerprint, device_label, expires_at)
     VALUES (?, ?, ?, ?, ?, datetime('now', '+30 days'))`
  )
    .bind(sessionId, tokenHash, userId, deviceFingerprint, deviceLabel)
    .run();

  // Soft abuse detection: >= 4 distinct device fingerprints in last 48 hours
  const distinctRow = await env.DB.prepare(
    `SELECT COUNT(DISTINCT device_fingerprint) AS cnt
     FROM sessions
     WHERE user_id = ? AND created_at >= datetime('now', '-48 hours')`
  )
    .bind(userId)
    .first();

  if ((distinctRow?.cnt || 0) >= 4) {
    await env.DB.prepare(
      `UPDATE users
       SET flagged_review = 1,
           flag_reason = 'High distinct device count within 48h',
           updated_at = datetime('now')
       WHERE id = ? AND flagged_review = 0`
    )
      .bind(userId)
      .run();
  }

  return { rawToken, sessionId, evictedCount, deviceLabel };
}

/**
 * Validates the current km_session cookie and returns status + user context.
 */
export async function getAuthenticatedSession(request, env) {
  const cookies = parseCookies(request.headers.get('cookie'));
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) {
    return { status: 'unauthenticated' };
  }

  const tokenHash = await sha256Hex(rawToken);
  const row = await env.DB.prepare(
    `SELECT
       s.id AS session_id,
       s.device_label,
       s.last_seen_at,
       s.expires_at,
       s.revoked_at,
       s.revoke_reason,
       (s.expires_at <= datetime('now')) AS is_expired,
       u.id AS user_id,
       u.name,
       u.email,
       u.phone,
       (u.password_hash IS NOT NULL) AS has_password
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`
  )
    .bind(tokenHash)
    .first();

  if (!row) {
    return { status: 'unauthenticated' };
  }

  if (row.revoked_at) {
    if (row.revoke_reason === 'device_limit_exceeded') {
      return {
        status: 'evicted',
        message:
          'You were signed out because your account was opened on another device. Log in again to continue here.',
      };
    }
    return { status: 'unauthenticated' };
  }

  if (row.is_expired) {
    return { status: 'expired', message: 'Your session expired. Please log in again.' };
  }

  // Throttle last_seen_at updates to once every 5 minutes to keep D1 writes low
  await env.DB.prepare(
    `UPDATE sessions
     SET last_seen_at = datetime('now')
     WHERE id = ? AND last_seen_at < datetime('now', '-5 minutes')`
  )
    .bind(row.session_id)
    .run();

  return {
    status: 'ok',
    session: {
      id: row.session_id,
      device_label: row.device_label,
      expires_at: row.expires_at,
    },
    user: {
      id: row.user_id,
      name: row.name,
      email: row.email,
      phone: row.phone,
      has_password: Boolean(row.has_password),
    },
  };
}

export async function revokeSessionFromRequest(request, env) {
  const cookies = parseCookies(request.headers.get('cookie'));
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return;
  const tokenHash = await sha256Hex(rawToken);
  await env.DB.prepare(
    `UPDATE sessions
     SET revoked_at = datetime('now'), revoke_reason = 'user_logout'
     WHERE token_hash = ? AND revoked_at IS NULL`
  )
    .bind(tokenHash)
    .run();
}
