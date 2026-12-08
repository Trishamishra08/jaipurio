// A seller waiting for approval gets a push-only token at sign-up, so the "approved"
// notification reaches their device. That token must only register a device: it is not
// a login anywhere else, and it stops working once the seller is approved or blocked.
const test = require('node:test');
const assert = require('node:assert');

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-secret-for-pending-push-0123456789';
const jwt = require('jsonwebtoken');
const User = require('../models/userModel');
const Vendor = require('../models/vendorModel');
const { jwtSecret } = require('../utils/jwtSecret');
const { protect, protectDevice, optionalProtect, signPendingVendorPushToken } = require('../middlewares/authMiddleware');

const VENDOR_ID = '64b000000000000000000001';
const vendors = new Map();
const chain = (value) => ({ select: () => Promise.resolve(value) });
Vendor.findById = (id) => chain(vendors.get(String(id)) || null);
User.findById = () => chain(null); // the push token's id is a Vendor id: never a User

const run = (mw, token) =>
  new Promise((resolve) => {
    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = {
      statusCode: 200,
      status(c) { this.statusCode = c; return this; },
      json(body) { resolve({ next: false, status: this.statusCode, body, req }); },
    };
    Promise.resolve(mw(req, res, () => resolve({ next: true, req }))).catch((e) => resolve({ error: e }));
  });

test('push token is signed for 14 days with the vendor-push role', () => {
  const p = jwt.verify(signPendingVendorPushToken(VENDOR_ID), jwtSecret());
  assert.equal(p.role, 'vendor-push');
  assert.equal(p.id, VENDOR_ID);
  assert.ok(p.exp - p.iat <= 14 * 86400);
});

test('pending seller: the push token registers a device as that seller', async () => {
  vendors.set(VENDOR_ID, { _id: VENDOR_ID, isApproved: false, isBlocked: false });
  const r = await run(protectDevice, signPendingVendorPushToken(VENDOR_ID));
  assert.equal(r.next, true);
  assert.equal(r.req.authRole, 'vendor');
  assert.equal(String(r.req.user._id), VENDOR_ID);
});

test('approved or blocked seller: the push token no longer works', async () => {
  vendors.set(VENDOR_ID, { _id: VENDOR_ID, isApproved: true, isBlocked: false });
  assert.equal((await run(protectDevice, signPendingVendorPushToken(VENDOR_ID))).status, 401);
  vendors.set(VENDOR_ID, { _id: VENDOR_ID, isApproved: false, isBlocked: true });
  assert.equal((await run(protectDevice, signPendingVendorPushToken(VENDOR_ID))).status, 401);
});

test('the push token is not a login: protect() refuses it, optionalProtect() ignores it', async () => {
  vendors.set(VENDOR_ID, { _id: VENDOR_ID, isApproved: false, isBlocked: false });
  const token = signPendingVendorPushToken(VENDOR_ID);
  const r = await run(protect, token);
  assert.equal(r.next, false);
  assert.equal(r.status, 401);
  const o = await run(optionalProtect, token);
  assert.equal(o.next, true);
  assert.equal(o.req.user, null);
});

test('normal vendor login token still goes through protect on the device route', async () => {
  vendors.set(VENDOR_ID, { _id: VENDOR_ID, isApproved: true, isBlocked: false, role: 'vendor' });
  const token = jwt.sign({ id: VENDOR_ID, role: 'vendor' }, jwtSecret(), { expiresIn: '1h' });
  const r = await run(protectDevice, token);
  assert.equal(r.next, true);
  assert.equal(r.req.authRole, 'vendor');
});
