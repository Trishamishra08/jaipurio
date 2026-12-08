// Admins get an inbox notification when a customer finishes sign-up, never for a
// pending OTP request ("New Customer") or for an existing customer logging in again.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { EVENTS } = require('../services/notificationEvents');

const src = fs.readFileSync(path.join(__dirname, '..', 'controllers', 'userController.js'), 'utf8');

test('customer-registered event goes to the admin customer page', () => {
  const ev = EVENTS['admin.customer_registered'];
  assert.ok(ev, 'event exists');
  assert.equal(ev.category, 'account');
  assert.equal(ev.title({}), 'New customer registered');
  assert.equal(ev.link({ userId: 'abc' }), '/admin/customers/edit/abc');
  assert.equal(ev.link({}), '/admin/customers');
  assert.equal(ev.body({ name: 'Asha', mobile: '9876543210' }), 'Asha · 9876543210');
});

test('OTP register notifies admins only when it creates the account', () => {
  const body = src.slice(src.indexOf('const register = async'), src.indexOf('const sendOtp = async'));
  assert.match(body, /const isNewAccount = user\.name === 'New Customer';/);
  assert.match(body, /await user\.save\(\);\s*if \(isNewAccount\) notifyCustomerRegistered\(user\);/);
});

test('pending OTP requests do not notify admins', () => {
  for (const name of ['sendRegisterOtp', 'sendOtp', 'verifyOtp']) {
    const start = src.indexOf(`const ${name} = async`);
    const end = src.indexOf('\nconst ', start + 10);
    assert.doesNotMatch(src.slice(start, end), /notifyCustomerRegistered/, name);
  }
});

test('seller sign-up notification opens the unverified vendors page', () => {
  assert.equal(EVENTS['admin.vendor_registered'].link({}), '/admin/marketplace/unverified-vendors');
});

test('sellers can read UI Blocks (read-only) for the product editor', () => {
  const routes = fs.readFileSync(path.join(__dirname, '..', 'routes', 'blogRoutes.js'), 'utf8');
  assert.match(routes, /router\.route\('\/ui-blocks'\)\.get\(protect, authorize\('admin', 'vendor'\), listUiBlocks\);/);
});

test('seller join requests: newest first, and the badge counts exactly the listed requests', () => {
  const vc = fs.readFileSync(path.join(__dirname, '..', 'controllers', 'vendorController.js'), 'utf8');
  const ac = fs.readFileSync(path.join(__dirname, '..', 'controllers', 'adminController.js'), 'utf8');
  assert.match(vc, /Vendor\.find\(\{ isApproved: false, isBlocked: \{ \$ne: true \} \}\)\.select\('-password'\)\.sort\(\{ createdAt: -1 \}\)/);
  assert.match(ac, /Vendor\.countDocuments\(\{ isApproved: false, isBlocked: \{ \$ne: true \} \}\)/);
});
