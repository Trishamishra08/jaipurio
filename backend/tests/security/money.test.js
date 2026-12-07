/**
 * Payment "Money" test (owner, 30 Nov 2026; skill rajendra-release-hardening, part C).
 *
 * Rule: an order becomes paid only when our server confirms it with the gateway and the amount matches.
 * A browser success call, a forged signature or a different amount must never create a paid order.
 * No network and no database here: the gateway HTTP calls are faked. Re-run after any change to a
 * payment route: `npm test` in backend/.
 */
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const axios = require('axios');

const razorpay = require('../../services/paymentGateways/razorpay');
const cashfree = require('../../services/paymentGateways/cashfree');

const KEY_SECRET = 'money-test-secret';
const sign = (orderId, paymentId, secret = KEY_SECRET) => crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
const withEnv = (vars, fn) => {
  const before = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, vars);
  for (const [k, v] of Object.entries(vars)) if (v === undefined) delete process.env[k];
  const restore = () => { for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
  try {
    const out = fn();
    if (out && typeof out.then === 'function') return out.finally(restore);
    restore();
    return out;
  } catch (e) {
    restore();
    throw e;
  }
};
const NO_KEYS = { RAZORPAY_KEY_ID: undefined, RAZORPAY_KEY_SECRET: undefined, CASHFREE_APP_ID: undefined, CASHFREE_SECRET_KEY: undefined };

test('Razorpay: only a signature made with our key secret passes', () => {
  const config = { keyId: 'rzp_test_x', keySecret: KEY_SECRET };
  const ok = { razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: sign('order_1', 'pay_1') };
  assert.strictEqual(razorpay.verifySignature(config, ok), true);
  assert.strictEqual(razorpay.verifySignature(config, { ...ok, razorpay_signature: sign('order_1', 'pay_1', 'attacker-secret') }), false);
  // A real signature for one order cannot be replayed on another order or payment.
  assert.strictEqual(razorpay.verifySignature(config, { ...ok, razorpay_order_id: 'order_2' }), false);
  assert.strictEqual(razorpay.verifySignature(config, { ...ok, razorpay_payment_id: 'pay_2' }), false);
  assert.strictEqual(razorpay.verifySignature(config, { ...ok, razorpay_signature: '' }), false);
  assert.strictEqual(razorpay.verifySignature(config, {}), false);
});

test('Razorpay: with no secret configured, production never accepts a payment (demo mode is dev only)', () => {
  withEnv({ ...NO_KEYS, NODE_ENV: 'production' }, () => {
    assert.strictEqual(razorpay.verifySignature({}, { razorpay_order_id: 'o', razorpay_payment_id: 'p', razorpay_signature: 'anything' }), false);
  });
});

test('Cashfree: with no keys configured, production reports not paid and cannot create an order', async () => {
  await withEnv({ ...NO_KEYS, NODE_ENV: 'production' }, async () => {
    const result = await cashfree.verifyPayment({}, { orderId: 'cf_1' });
    assert.strictEqual(result.paid, false);
    await assert.rejects(() => cashfree.createOrder({}, { amount: 500, receipt: 'r1' }), /not configured/);
  });
});

test('Cashfree: paid comes only from Cashfree order status, with the amount Cashfree collected', async (t) => {
  const config = { appId: 'TEST_app', secretKey: 'cf-secret' };
  const answer = (order, payments = []) => t.mock.method(axios, 'get', async (url) => ({ data: /\/payments$/.test(url) ? payments : order }));

  let get = answer({ order_status: 'ACTIVE', order_amount: 1499 });
  let result = await cashfree.verifyPayment(config, { orderId: 'cf_1' });
  assert.deepStrictEqual([result.paid, result.status, result.amount], [false, 'ACTIVE', 1499]);
  assert.match(get.mock.calls[0].arguments[0], /^https:\/\/sandbox\.cashfree\.com\/pg\/orders\/cf_1$/);
  get.mock.restore();

  for (const status of ['EXPIRED', 'TERMINATED', 'TERMINATION_REQUESTED']) {
    get = answer({ order_status: status, order_amount: 1499 });
    result = await cashfree.verifyPayment(config, { orderId: 'cf_1' });
    assert.strictEqual(result.paid, false, status);
    get.mock.restore();
  }

  get = answer({ order_status: 'PAID', order_amount: '1499.00' }, [{ payment_status: 'SUCCESS', cf_payment_id: 77, payment_group: 'upi' }]);
  result = await cashfree.verifyPayment(config, { orderId: 'cf_1' });
  assert.deepStrictEqual(result, { paid: true, amount: 1499, paymentId: '77', method: 'upi', status: 'PAID' });
  get.mock.restore();
});

test('Cashfree: an order id cannot break out of the Cashfree URL', async (t) => {
  const get = t.mock.method(axios, 'get', async () => ({ data: { order_status: 'ACTIVE', order_amount: 1 } }));
  await cashfree.verifyPayment({ appId: 'TEST_app', secretKey: 'cf-secret' }, { orderId: '../payouts?x=1' });
  assert.match(get.mock.calls[0].arguments[0], /\/orders\/\.\.%2Fpayouts%3Fx%3D1$/);
});

/* The order controller needs the database, so these guard its source: every online gateway must go through
 * the signature / server-side check, the amount check and the atomic claim before an order is saved. */
test('order controller keeps the checks in front of "paid"', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../controllers/orderController.js'), 'utf8');
  assert.match(src, /if \(!gateway\.verifySignature\(config, \{ razorpay_order_id, razorpay_payment_id, razorpay_signature \}\)\)/);
  assert.match(src, /getGateway\('cashfree'\)\.verifyPayment\(config, \{ orderId \}\)/);
  assert.match(src, /if \(!result\.paid\)/);
  // paid amount vs what we asked for (Cashfree) and vs the re-priced order (every gateway)
  assert.match(src, /Math\.abs\(Number\(result\.amount\) - Number\(txn\.amount\)\) > 0\.01/);
  assert.match(src, /Math\.abs\(Number\(txn\.amount\) - Number\(quote\.total\)\) > 0\.01/);
  // the payment must be one we started, for this customer, and is completed once
  assert.ok((src.match(/user: req\.user\._id/g) || []).length >= 2);
  assert.ok((src.match(/respondIfAlreadyPaid\(txn, res\)/g) || []).length >= 2);
});

test('production build ships no source maps (release hardening B1)', () => {
  const vite = fs.readFileSync(path.join(__dirname, '../../../frontend/vite.config.js'), 'utf8');
  assert.doesNotMatch(vite, /sourcemap\s*:\s*(true|['"]inline['"]|['"]hidden['"])/);
});
