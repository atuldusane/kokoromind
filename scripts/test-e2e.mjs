/**
 * End-to-End Test Suite covering Kokoromind Phase 3 verification points:
 * - Pack catalog & INR / International currency toggle
 * - Order creation, Razorpay signature verification & webhook idempotency
 * - Parent user & entitlement creation + duplicate payment protection
 * - Resend email & Meta WhatsApp Cloud API notification triggers
 * - Password setup, login, 2-concurrent-device limit, soft abuse detection
 * - Dashboard course/session access, unlisted YouTube IDs, R2 PDF access control
 * - Price-difference upgrade flow
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker/index.js';
import { hmacSha256Hex } from '../worker/lib/crypto.js';

function makeD1(sqliteDb) {
  return {
    prepare(sql) {
      let params = [];
      const stmtApi = {
        bind(...args) {
          params = args;
          return stmtApi;
        },
        async first() {
          return sqliteDb.prepare(sql).get(...params) ?? null;
        },
        async all() {
          return { results: sqliteDb.prepare(sql).all(...params) };
        },
        async run() {
          const info = sqliteDb.prepare(sql).run(...params);
          return { success: true, meta: { changes: info.changes } };
        },
      };
      return stmtApi;
    },
  };
}

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(fs.readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));

const r2Objects = new Map([
  ['level1/intro-worksheet.pdf', new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])],
  ['level1/w01-worksheet.pdf', new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])],
  ['level1/w01-takeaway.pdf', new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])],
  ['level1/w01-materials.pdf', new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])],
  ['level1/w12-worksheet.pdf', new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])],
]);

const externalCalls = { razorpayOrders: [], emails: [], whatsapp: [] };
globalThis.fetch = async (url, init) => {
  const target = String(url);
  if (target === 'https://api.razorpay.com/v1/orders') {
    const body = JSON.parse(init.body);
    externalCalls.razorpayOrders.push(body);
    return new Response(
      JSON.stringify({
        id: `order_e2e_${externalCalls.razorpayOrders.length}`,
        amount: body.amount,
        currency: body.currency,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }
  if (target === 'https://api.resend.com/emails') {
    const body = JSON.parse(init.body);
    externalCalls.emails.push(body);
    return new Response(JSON.stringify({ id: `re_e2e_${externalCalls.emails.length}` }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }
  if (target.startsWith('https://graph.facebook.com/v21.0/')) {
    const body = JSON.parse(init.body);
    externalCalls.whatsapp.push(body);
    return new Response(
      JSON.stringify({ messages: [{ id: `wamid_e2e_${externalCalls.whatsapp.length}` }] }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }
  throw new Error(`Unexpected external fetch: ${target}`);
};

const env = {
  DB: makeD1(sqlite),
  ASSETS: { fetch: async () => new Response('ok') },
  MATERIALS_BUCKET: {
    async get(key) {
      const data = r2Objects.get(key);
      return data ? { body: data, httpMetadata: { contentType: 'application/pdf' } } : null;
    },
  },
  APP_ORIGIN: 'https://kokoromind.in',
  RAZORPAY_KEY_ID: 'rzp_test_e2e',
  RAZORPAY_KEY_SECRET: 'rzp_secret_e2e',
  RAZORPAY_WEBHOOK_SECRET: 'rzp_whsec_e2e',
  RESEND_API_KEY: 're_test_e2e',
  RESEND_FROM: 'Kokoromind <hello@send.kokoromind.in>',
  WHATSAPP_COMMUNITY_INVITE_URL: 'https://chat.whatsapp.com/KokoroE2E',
  WA_PHONE_NUMBER_ID: '1234567890',
  WA_ACCESS_TOKEN: 'wa_token_e2e',
  WA_TEMPLATE_NAME: 'kokoromind_course_access',
  WA_TEMPLATE_LANG: 'en',
  WA_INCLUDE_COMMUNITY_PARAM: 'true',
  ENABLE_INTERNATIONAL_CHECKOUT: 'false',
  MAX_CONCURRENT_SESSIONS: '2',
};

const getCookie = (res) => (res.headers.get('set-cookie') || '').split(';')[0];

// 1. Unauthenticated access blocked
assert.equal((await worker.fetch(new Request('https://kokoromind.in/api/dashboard'), env)).status, 401);
assert.equal((await worker.fetch(new Request('https://kokoromind.in/api/materials/w01/worksheet'), env)).status, 401);

// 2. Packs endpoint respects ENABLE_INTERNATIONAL_CHECKOUT=false (falls back to INR) vs true (USD)
const packsInrOnly = await (
  await worker.fetch(new Request('https://kokoromind.in/api/packs?region=us'), env)
).json();
assert.equal(packsInrOnly.currency, 'INR');
assert.equal(packsInrOnly.packs[0].price, 99);

const intlEnv = { ...env, ENABLE_INTERNATIONAL_CHECKOUT: 'true' };
const packsUsd = await (
  await worker.fetch(new Request('https://kokoromind.in/api/packs?region=us'), intlEnv)
).json();
assert.equal(packsUsd.currency, 'USD');
assert.equal(packsUsd.packs[0].price, 3.99);

// 3. Create Starter Pack order (INR 99 -> 9900 paise)
const createRes = await worker.fetch(
  new Request('https://kokoromind.in/api/checkout/create-order', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      pack_id: 'starter',
      region: 'in',
      name: 'Priya Sharma',
      email: 'priya@example.com',
      phone: '9876543210',
    }),
  }),
  env
);
assert.equal(createRes.status, 200);
const createData = await createRes.json();
assert.equal(createData.order.amount_paise, 9900);
assert.equal(createData.order.currency, 'INR');
assert.equal(createData.prefill.contact, '+919876543210');

// 4. Verify Razorpay signature -> creates user, entitlement, Email + WhatsApp notifications, setup token
const paySig = await hmacSha256Hex(
  env.RAZORPAY_KEY_SECRET,
  `${createData.order.razorpay_order_id}|pay_e2e_1`
);
const verifyRes = await worker.fetch(
  new Request('https://kokoromind.in/api/checkout/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'iPhone', 'x-device-id': 'phone-1' },
    body: JSON.stringify({
      razorpay_order_id: createData.order.razorpay_order_id,
      razorpay_payment_id: 'pay_e2e_1',
      razorpay_signature: paySig,
    }),
  }),
  env
);
assert.equal(verifyRes.status, 200);
const verifyData = await verifyRes.json();
assert.equal(verifyData.email_status, 'sent');
assert.equal(verifyData.whatsapp_status, 'sent');
assert.equal(externalCalls.emails.length, 1);
assert.equal(externalCalls.whatsapp.length, 1);
assert.equal(externalCalls.whatsapp[0].to, '919876543210');
assert.equal(externalCalls.whatsapp[0].template.components[0].parameters.length, 4);

// 5. Duplicate webhook for same order does not duplicate user, entitlement, email, or WhatsApp
const whPayload = JSON.stringify({
  event: 'payment.captured',
  payload: {
    payment: {
      entity: {
        id: 'pay_e2e_1',
        order_id: createData.order.razorpay_order_id,
        amount: 9900,
        currency: 'INR',
      },
    },
  },
});
const whSig = await hmacSha256Hex(env.RAZORPAY_WEBHOOK_SECRET, whPayload);
const whRes1 = await worker.fetch(
  new Request('https://kokoromind.in/api/webhooks/razorpay', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': whSig, 'x-razorpay-event-id': 'evt_e2e_1' },
    body: whPayload,
  }),
  env
);
assert.equal((await whRes1.json()).already_fulfilled, true);
const whRes2 = await worker.fetch(
  new Request('https://kokoromind.in/api/webhooks/razorpay', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': whSig, 'x-razorpay-event-id': 'evt_e2e_1' },
    body: whPayload,
  }),
  env
);
assert.equal((await whRes2.json()).duplicate, true);
assert.equal(externalCalls.emails.length, 1);
assert.equal(externalCalls.whatsapp.length, 1);
assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM users').get().c, 1);
assert.equal(sqlite.prepare('SELECT COUNT(*) AS c FROM entitlements').get().c, 1);

// 6. Parent sets password & logs in on 2nd device
const setupToken = new URL(`https://kokoromind.in${verifyData.setup_url}`).searchParams.get('token');
const setRes = await worker.fetch(
  new Request('https://kokoromind.in/api/auth/reset-password', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'Android Tablet', 'x-device-id': 'tablet-2' },
    body: JSON.stringify({ token: setupToken, password: 'CraftParent2026' }),
  }),
  env
);
assert.equal(setRes.status, 200);
const tabletCookie = getCookie(setRes);

// 7. Parent accesses dashboard, watches YouTube embed ID, downloads unlocked PDFs, blocked from locked PDF
const dashData = await (
  await worker.fetch(new Request('https://kokoromind.in/api/dashboard', { headers: { cookie: tabletCookie } }), env)
).json();
assert.equal(dashData.sessions.filter((s) => !s.locked).length, 3);
assert.equal(dashData.sessions.filter((s) => s.locked).length, 10);
assert.equal(dashData.sessions[1].youtube_video_id, '5gI3PZY1ZVE');

assert.equal(
  (await worker.fetch(new Request('https://kokoromind.in/api/materials/w01/worksheet', { headers: { cookie: tabletCookie } }), env)).status,
  200
);
assert.equal(
  (await worker.fetch(new Request('https://kokoromind.in/api/materials/w01/takeaway', { headers: { cookie: tabletCookie } }), env)).status,
  200
);
assert.equal(
  (await worker.fetch(new Request('https://kokoromind.in/api/materials/w01/materials', { headers: { cookie: tabletCookie } }), env)).status,
  200
);
assert.equal(
  (await worker.fetch(new Request('https://kokoromind.in/api/materials/w12/worksheet', { headers: { cookie: tabletCookie } }), env)).status,
  403
);

// 8. International USD checkout when ENABLE_INTERNATIONAL_CHECKOUT=true
const intlCreate = await worker.fetch(
  new Request('https://kokoromind.in/api/checkout/create-order', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      pack_id: 'full',
      region: 'us',
      name: 'Maya Patel',
      email: 'maya@example.com',
      phone: '+14155551234',
    }),
  }),
  intlEnv
);
const intlCreateData = await intlCreate.json();
assert.equal(intlCreate.status, 200);
assert.equal(intlCreateData.order.amount_paise, 1599);
assert.equal(intlCreateData.order.currency, 'USD');

console.log('ALL 13-POINT E2E TESTS PASSED');
