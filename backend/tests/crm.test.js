// Run: npm test. No database or network: fetch and models are stubbed.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const resolve = (p) => require.resolve(path.join(__dirname, '..', p));
const stub = (file, exports) => {
  require.cache[resolve(file)] = { id: resolve(file), filename: resolve(file), loaded: true, exports };
};

const crmCalls = [];
const realFetch = global.fetch;
const env = { CRM_URL: process.env.CRM_URL, CRM_TOKEN: process.env.CRM_TOKEN };
const restore = () => {
  global.fetch = realFetch;
  for (const k of Object.keys(env)) {
    if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k];
  }
};

const { sendToCrm } = require('../services/crm');

test('posts the JSON with the token header', async () => {
  process.env.CRM_URL = 'https://crm.example/crm/in/9';
  process.env.CRM_TOKEN = 'tok123';
  let seen;
  global.fetch = async (url, opts) => { seen = { url, opts }; return { ok: true, status: 201 }; };
  try {
    const ok = await sendToCrm({ kind: 'enquiry', name: 'A' });
    assert.equal(ok, true);
    assert.equal(seen.url, 'https://crm.example/crm/in/9');
    assert.equal(seen.opts.method, 'POST');
    assert.equal(seen.opts.headers['X-CRM-Token'], 'tok123');
    assert.equal(seen.opts.headers['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(seen.opts.body), { kind: 'enquiry', name: 'A' });
    assert.ok(seen.opts.signal, 'has a timeout signal');
  } finally { restore(); }
});

test('without CRM_URL/CRM_TOKEN it posts through the internal relay with the customer host', async () => {
  let seen;
  global.fetch = async (url, opts) => { seen = { url, opts }; return { ok: true, status: 201 }; };
  try {
    delete process.env.CRM_URL; delete process.env.CRM_TOKEN;
    const req = { get: (h) => ({ host: 'www.jaipurio.in' })[h.toLowerCase()] };
    assert.equal(await sendToCrm({ kind: 'order' }, req), true);
    assert.equal(seen.url, 'http://jaipurio-web:8081/crm/in/7');
    assert.equal(seen.opts.headers['X-CRM-Host'], 'www.jaipurio.in');
    assert.equal(seen.opts.headers['X-CRM-Token'], undefined);
  } finally { restore(); }
});

test('does nothing without env when the customer host is unknown', async () => {
  let called = false;
  global.fetch = async () => { called = true; return { ok: true }; };
  try {
    delete process.env.CRM_URL; delete process.env.CRM_TOKEN;
    assert.equal(await sendToCrm({ kind: 'enquiry' }), false);
    process.env.CRM_URL = 'https://crm.example/x';
    assert.equal(await sendToCrm({ kind: 'enquiry' }), false);
    assert.equal(called, false);
  } finally { restore(); }
});

test('swallows a network error and a timeout without throwing or logging personal data', async () => {
  process.env.CRM_URL = 'https://crm.example/x';
  process.env.CRM_TOKEN = 't';
  const logged = [];
  const origErr = console.error;
  console.error = (...a) => logged.push(a.join(' '));
  try {
    global.fetch = async () => { throw new Error('ECONNRESET to rajendra@example.com'); };
    assert.equal(await sendToCrm({ email: 'rajendra@example.com' }), false);
    global.fetch = async () => { const e = new Error('timed out'); e.name = 'TimeoutError'; throw e; };
    assert.equal(await sendToCrm({}), false);
    assert.equal(logged.length, 2);
    assert.ok(logged.every((l) => !l.includes('@')));
  } finally { console.error = origErr; restore(); }
});

test('contact form handler forwards kind enquiry with the saved record id and keeps its response', async () => {
  stub('models/contactModel.js', { create: async (d) => ({ _id: 'c1', ...d }) });
  stub('services/notify.js', { notify: () => {} });
  stub('utils/mailer.js', { sendMail: async () => {} });
  stub('services/crm.js', { sendToCrm: (p) => { crmCalls.push(p); return Promise.resolve(); }, TIMEOUT_MS: 4000 });
  const { submitContact } = require('../controllers/contactController');
  let status; let body;
  const res = { status(s) { status = s; return this; }, json(b) { body = b; return this; } };
  await submitContact({ body: { name: 'Asha', email: 'a@x.in', phone: '999', subject: 'Hi', message: 'Do you ship to Pune?' }, get: () => '', ip: '' }, res);
  assert.equal(status, 201);
  assert.deepEqual(body, { success: true, data: { id: 'c1' } });
  assert.equal(crmCalls.length, 1);
  assert.equal(crmCalls[0].kind, 'enquiry');
  assert.equal(crmCalls[0].ref, 'c1');
  assert.equal(crmCalls[0].message, 'Do you ship to Pune?');
  assert.equal(crmCalls[0].source, 'contact-form');
});

test('order placed forwards kind order with the order number and no payment data', async () => {
  crmCalls.length = 0;
  stub('services/notify.js', { notify: async () => {}, orderRef: (o) => o.orderNumber, orderVendorIds: () => [] });
  const { notifyOrderCreated } = require('../services/orderNotifications');
  await notifyOrderCreated({
    _id: 'o1', orderNumber: 'JP-1042', totalPrice: 1500, customerName: 'Asha', customerPhone: '999', customerEmail: 'a@x.in',
    orderItems: [{ vendor: 'v1' }], shippingAddress: { city: 'Pune' }, paymentResult: { id: 'pay_secret' },
  }, { paid: true });
  assert.equal(crmCalls.length, 1);
  assert.equal(crmCalls[0].kind, 'order');
  assert.equal(crmCalls[0].ref, 'JP-1042');
  assert.doesNotMatch(JSON.stringify(crmCalls[0]), /pay_secret/);
});
