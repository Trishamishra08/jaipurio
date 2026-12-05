/**
 * Security: roles, ownership, payouts, webhook (KAWACH, 5 Dec 2026).
 *
 * No network and no database: model statics are faked with t.mock.method, and
 * notify / CRM are swapped for no-ops before the controllers load. Any database
 * call that is not faked fails at once (bufferCommands off) instead of hanging.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

mongoose.set('bufferCommands', false);
delete process.env.JWT_ACCESS_SECRET;

// Silence side effects before the controllers destructure them.
const notifySvc = require('../../services/notify');
notifySvc.notify = () => {};
require('../../services/crm').sendToCrm = () => {};
require('../../services/orderNotifications').notifyOrderCreated = () => {};

const User = require('../../models/userModel');
const Vendor = require('../../models/vendorModel');
const Product = require('../../models/productModel');
const Order = require('../../models/orderModel');
const ReturnRequest = require('../../models/returnRequestModel');
const Payout = require('../../models/payoutModel');
const Earning = require('../../models/earningModel');

const userCtl = require('../../controllers/userController');
const vendorCtl = require('../../controllers/vendorController');
const productCtl = require('../../controllers/productController');
const orderCtl = require('../../controllers/orderController');
const flowCtl = require('../../controllers/orderFlowController');
const returnCtl = require('../../controllers/returnController');
const payoutCtl = require('../../controllers/payoutController');
const shipCtl = require('../../controllers/shipping.controller');
const incompleteCtl = require('../../controllers/incompleteOrderController');
const { protect, authorize } = require('../../middlewares/authMiddleware');
const { jwtSecret } = require('../../utils/jwtSecret');
const { isAllowedOrigin } = require('../../utils/corsOrigins');
const { isStaticOtpMode } = require('../../services/otpService');

const id = () => new mongoose.Types.ObjectId();
const mkRes = () => ({
  statusCode: 200,
  body: undefined,
  status(c) { this.statusCode = c; return this; },
  json(b) { this.body = b; return this; },
  send(b) { this.body = b; return this; },
});
// Runs a handler that may call next(err) (express error handler semantics).
const run = async (handler, req) => {
  const res = mkRes();
  let error = null;
  await handler(req, res, (err) => { error = err || null; });
  if (error && res.statusCode === 200) res.statusCode = 500;
  return { res, error };
};
const withEnv = async (vars, fn) => {
  const before = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(vars)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return await fn(); } finally {
    for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
};
const query = (value) => ({ select: async () => value, populate() { return this; }, then: (r, j) => Promise.resolve(value).then(r, j) });

const ADMIN = { _id: id(), role: 'admin' };
const VENDOR_A = { _id: id(), role: 'vendor', storeName: 'A' };
const VENDOR_B = { _id: id(), role: 'vendor', storeName: 'B' };
const CUSTOMER = { _id: id(), role: 'user', name: 'C' };
const OTHER_CUSTOMER = { _id: id(), role: 'user', name: 'D' };

/* ---------------- C1: public signup always makes a customer ---------------- */
test('C1 signup ignores a role in the body and always creates role "user"', async (t) => {
  t.mock.method(User, 'findOne', async () => null);
  const create = t.mock.method(User, 'create', async (doc) => ({ ...doc, id: 'u1', _id: 'u1' }));
  const { res } = await run(userCtl.signup, { body: { name: 'Eve', email: 'e@x.in', password: 'pass1234', role: 'admin', vendorDetails: { x: 1 } } });
  assert.strictEqual(res.statusCode, 201);
  const doc = create.mock.calls[0].arguments[0];
  assert.strictEqual(doc.role, 'user');
  assert.strictEqual(doc.vendorDetails, undefined);
  assert.strictEqual(res.body.data.role, 'user');
});

/* ---------------- C2: vendor register whitelist, plan, errors ---------------- */
const registerBody = () => ({
  fullName: 'Seller One', email: 's@x.in', mobile: '9876500000', password: 'secret12', confirmPassword: 'secret12',
  businessName: 'Biz', gstNumber: '', businessType: 'Proprietorship', businessAddress: 'Addr', city: 'Jaipur', state: 'Rajasthan',
  accountHolderName: 'S', bankName: 'SBI', accountNumber: '123456789', ifscCode: 'SBIN0000001', upiId: '',
  storeName: 'Store', storeDescription: 'Lovely crafts', categories: ['Decor'], documents: ['/uploads/a.pdf'],
  termsAccepted: true, policiesAccepted: true,
});

test('C2 vendor register keeps form fields and drops role/approval/KYC/bank/commission/fcm', async (t) => {
  t.mock.method(Vendor, 'findOne', async () => null);
  const create = t.mock.method(Vendor, 'create', async (doc) => ({ ...doc, _id: id() }));
  const body = { ...registerBody(), plan: 'Growth', role: 'admin', isApproved: true, kycStatus: 'Verified', bankVerified: true, commissionRate: 0, fcmTokens: ['x'], isBlocked: false };
  const { res } = await run(vendorCtl.registerVendor, { body });
  assert.strictEqual(res.statusCode, 201);
  const doc = create.mock.calls[0].arguments[0];
  for (const k of ['role', 'bankVerified', 'fcmTokens', 'isBlocked', 'confirmPassword', 'termsAccepted']) assert.strictEqual(doc[k], undefined, k);
  assert.strictEqual(doc.isApproved, false);
  assert.strictEqual(doc.kycStatus, 'Pending');
  assert.strictEqual(doc.plan, 'Growth');
  assert.strictEqual(doc.commissionRate, 12);
  assert.notStrictEqual(doc.password, 'secret12');
  for (const k of ['fullName', 'email', 'mobile', 'businessName', 'accountNumber', 'ifscCode', 'storeName', 'categories', 'documents']) assert.deepStrictEqual(doc[k], body[k], k);
});

test('C2 every field the 5-step register form sends is accepted', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../../frontend/src/components/vendor/VendorRegister.jsx'), 'utf8');
  const block = src.slice(src.indexOf('useState({', src.indexOf('formData')), src.indexOf('});', src.indexOf('formData')));
  const keys = [...block.matchAll(/^\s*(\w+):/gm)].map((m) => m[1]);
  const uiOnly = new Set(['confirmPassword', 'termsAccepted', 'policiesAccepted']);
  const body = Object.fromEntries(keys.map((k) => [k, 'v']));
  const picked = vendorCtl.pickRegisterFields({ ...body, documents: [] });
  for (const k of keys) if (!uiOnly.has(k)) assert.ok(k in picked, `form field ${k} must be kept`);
  assert.ok('documents' in picked);
});

test('C2 unknown plan, missing password, defaults to Starter', async (t) => {
  t.mock.method(Vendor, 'findOne', async () => null);
  const create = t.mock.method(Vendor, 'create', async (doc) => ({ ...doc, _id: id() }));
  let r = await run(vendorCtl.registerVendor, { body: { ...registerBody(), plan: 'Free' } });
  assert.strictEqual(r.res.statusCode, 400);
  r = await run(vendorCtl.registerVendor, { body: { ...registerBody(), plan: '__proto__' } });
  assert.strictEqual(r.res.statusCode, 400);
  const noPass = registerBody(); delete noPass.password;
  r = await run(vendorCtl.registerVendor, { body: noPass });
  assert.strictEqual(r.res.statusCode, 400);
  assert.strictEqual(create.mock.callCount(), 0);
  r = await run(vendorCtl.registerVendor, { body: registerBody() });
  assert.strictEqual(r.res.statusCode, 201);
  assert.strictEqual(create.mock.calls[0].arguments[0].plan, 'Starter');
  assert.strictEqual(create.mock.calls[0].arguments[0].commissionRate, 15);
});

test('C2 model validation error on register is a 400, not a 500', async (t) => {
  t.mock.method(Vendor, 'findOne', async () => null);
  t.mock.method(Vendor, 'create', async () => { const e = new Error('storeName: Path `storeName` is required.'); e.name = 'ValidationError'; throw e; });
  const { res } = await run(vendorCtl.registerVendor, { body: registerBody() });
  assert.strictEqual(res.statusCode, 400);
});

test('C2 vendor profile update cannot change plan/commission/role/approval; new bank details reset bankVerified', async (t) => {
  const current = { _id: VENDOR_A._id, accountNumber: '111', ifscCode: 'SBIN0000001', plan: 'Starter' };
  t.mock.method(Vendor, 'findOne', async () => null);
  t.mock.method(Vendor, 'findById', () => query(current));
  const upd = t.mock.method(Vendor, 'findByIdAndUpdate', (vid, update) => query({ ...current, ...update }));
  const body = { storeName: 'New', accountNumber: '222', plan: 'Premium', commissionRate: 1, role: 'admin', isApproved: true, bankVerified: true, kycStatus: 'Verified' };
  const { res } = await run(vendorCtl.updateVendorProfile, { user: VENDOR_A, body });
  assert.strictEqual(res.statusCode, 200);
  const update = upd.mock.calls[0].arguments[1];
  for (const k of ['plan', 'commissionRate', 'role', 'isApproved', 'kycStatus']) assert.strictEqual(update[k], undefined, k);
  assert.strictEqual(update.bankVerified, false);
  assert.strictEqual(update.pendingPlan, 'Premium');

  upd.mock.resetCalls();
  await run(vendorCtl.updateVendorProfile, { user: VENDOR_A, body: { storeName: 'Same bank', accountNumber: '111', ifscCode: 'SBIN0000001' } });
  assert.strictEqual(upd.mock.calls[0].arguments[1].bankVerified, undefined);
});

/* ---------------- C3: products ---------------- */
test('C3 product routes need admin or vendor; customers get 403', async () => {
  const src = fs.readFileSync(path.join(__dirname, '../../routes/productRoutes.js'), 'utf8');
  for (const line of [/router\.post\('\/', protect, sellerOrAdmin,/, /router\.put\('\/:id', protect, sellerOrAdmin,/, /router\.delete\('\/:id', protect, sellerOrAdmin,/, /router\.put\('\/:id\/submit', protect, sellerOrAdmin,/, /router\.post\('\/:id\/duplicate', protect, sellerOrAdmin,/]) {
    assert.match(src, line);
  }
  const res = mkRes();
  let passed = false;
  authorize('admin', 'vendor')({ user: CUSTOMER }, res, () => { passed = true; });
  assert.strictEqual(passed, false);
  assert.strictEqual(res.statusCode, 403);
});

test('C3 product create/update/delete/submit/duplicate: admin or owning vendor only', async (t) => {
  const product = { _id: id(), vendor: VENDOR_A._id, title: 'T', deleteOne: async () => {}, toObject() { return { ...this }; } };
  t.mock.method(Product, 'findById', async () => product);
  for (const handler of [productCtl.updateProduct, productCtl.deleteProduct, productCtl.submitProduct, productCtl.duplicateProduct]) {
    for (const user of [CUSTOMER, VENDOR_B]) {
      const { res } = await run(handler, { user, params: { id: String(product._id) }, body: {} });
      assert.strictEqual(res.statusCode, 403, `${handler.name} by ${user.role}`);
    }
  }
  const { res } = await run(productCtl.createProduct, { user: CUSTOMER, body: { title: 'x' } });
  assert.strictEqual(res.statusCode, 403);
  assert.strictEqual(productCtl.canManageProduct(ADMIN, product), true);
  assert.strictEqual(productCtl.canManageProduct(VENDOR_A, product), true);
  assert.strictEqual(productCtl.canManageProduct(VENDOR_B, product), false);
  assert.strictEqual(productCtl.canManageProduct(CUSTOMER, { vendor: CUSTOMER._id }), false);
  assert.strictEqual(productCtl.canCreateProduct(VENDOR_B), true);
});

/* ---------------- C4: order item status ---------------- */
const makeOrder = (over = {}) => {
  const items = [
    { _id: id(), vendor: VENDOR_A._id, status: 'Processing', name: 'a' },
    { _id: id(), vendor: VENDOR_B._id, status: 'Processing', name: 'b' },
  ];
  return { _id: id(), user: CUSTOMER._id, orderItems: items, orderStatus: 'Processing', shipment: { number: 'S1', status: 'Processing' }, paymentMethod: 'COD', save: async function () { return this; }, ...over };
};

test('C4 order item status: only admin or the vendor of that item', async (t) => {
  const order = makeOrder();
  t.mock.method(Order, 'findById', async () => order);
  const req = (user, item) => ({ user, params: { orderId: String(order._id), itemId: String(item._id) }, body: { status: 'Dispatched' } });
  assert.strictEqual((await run(orderCtl.updateOrderItemStatus, req(CUSTOMER, order.orderItems[0]))).res.statusCode, 403);
  assert.strictEqual((await run(orderCtl.updateOrderItemStatus, req(VENDOR_B, order.orderItems[0]))).res.statusCode, 403);
  assert.strictEqual(order.orderItems[0].status, 'Processing');
  assert.strictEqual((await run(orderCtl.updateOrderItemStatus, req(VENDOR_A, order.orderItems[0]))).res.statusCode, 200);
  assert.strictEqual(order.orderItems[0].status, 'Dispatched');
  assert.strictEqual((await run(orderCtl.updateOrderItemStatus, req(ADMIN, order.orderItems[1]))).res.statusCode, 200);
});

/* ---------------- H3/H4/H5: order flow ---------------- */
test('H4 accept/order-status/shipment/complete: never the customer, a vendor only on its orders', async (t) => {
  const order = makeOrder();
  t.mock.method(Order, 'findById', async () => order);
  const other = makeOrder({ orderItems: [{ _id: id(), vendor: VENDOR_B._id }] });
  for (const handler of [flowCtl.acceptOrder, flowCtl.updateOrderTrack, flowCtl.updateShipmentTrack, flowCtl.completeOrder]) {
    const { res } = await run(handler, { user: CUSTOMER, params: { id: String(order._id) }, body: { orderStatus: 'Completed', status: 'Delivered' } });
    assert.strictEqual(res.statusCode, 403, handler.name);
  }
  assert.strictEqual(flowCtl.canManageOrder({ user: VENDOR_A }, other), false);
  assert.strictEqual(flowCtl.canManageOrder({ user: ADMIN }, other), true);
  // Customer still reads own order.
  assert.strictEqual(flowCtl.canAccessOrder({ user: CUSTOMER }, order), true);
  assert.strictEqual(flowCtl.canAccessOrder({ user: OTHER_CUSTOMER }, order), false);
});

test('H4 a vendor marking the shipment Delivered moves only its own items', async (t) => {
  const order = makeOrder();
  t.mock.method(Order, 'findById', async () => order);
  const { res } = await run(flowCtl.updateShipmentTrack, { user: VENDOR_A, params: { id: String(order._id) }, body: { status: 'Delivered' } });
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(order.orderItems[0].status, 'Delivered');
  assert.strictEqual(order.orderItems[1].status, 'Processing');
});

test('H3 shipments list: vendor own, admin all, customer 403', async (t) => {
  const find = t.mock.method(Order, 'find', () => ({ populate() { return this; }, sort: async () => [] }));
  assert.strictEqual((await run(flowCtl.listShipments, { user: CUSTOMER })).res.statusCode, 403);
  await run(flowCtl.listShipments, { user: VENDOR_A });
  assert.deepStrictEqual(find.mock.calls[0].arguments[0], { 'orderItems.vendor': VENDOR_A._id });
  await run(flowCtl.listShipments, { user: ADMIN });
  assert.deepStrictEqual(find.mock.calls[1].arguments[0], {});
});

test('H5 earnings release is admin only (route and controller)', async () => {
  assert.strictEqual((await run(flowCtl.releaseEarnings, { user: VENDOR_A, body: { force: true } })).res.statusCode, 403);
  assert.strictEqual((await run(flowCtl.releaseEarnings, { user: CUSTOMER, body: {} })).res.statusCode, 403);
  const src = fs.readFileSync(path.join(__dirname, '../../routes/orderRoutes.js'), 'utf8');
  assert.match(src, /router\.post\('\/earnings\/release', protect, authorize\('admin'\), releaseEarnings\)/);
});

/* ---------------- C5: returns ---------------- */
test('C5 return: only the customer who owns the order opens it', async (t) => {
  const order = makeOrder({ isDelivered: true });
  t.mock.method(Order, 'findById', async () => order);
  const create = t.mock.method(ReturnRequest, 'create', async (d) => ({ ...d, _id: id() }));
  t.mock.method(ReturnRequest, 'countDocuments', async () => 0);
  t.mock.method(ReturnRequest, 'findOne', () => query(null));
  for (const user of [OTHER_CUSTOMER, VENDOR_A, ADMIN]) {
    const { res } = await run(returnCtl.createReturn, { user, body: { orderId: String(order._id), reason: 'broken' } });
    assert.strictEqual(res.statusCode, 403, user.role);
  }
  assert.strictEqual(create.mock.callCount(), 0);
  assert.strictEqual(returnCtl.canCreateReturn(CUSTOMER, order), true);
});

test('C5 return advance/reject: admin or the return\'s vendor, never the customer', async (t) => {
  const ret = { _id: id(), order: id(), vendor: VENDOR_A._id, user: CUSTOMER._id, status: 'Vendor Review', save: async () => {} };
  t.mock.method(ReturnRequest, 'findById', async () => ret);
  for (const handler of [returnCtl.advanceReturn, returnCtl.rejectReturn]) {
    for (const user of [CUSTOMER, VENDOR_B]) {
      const { res } = await run(handler, { user, params: { id: String(ret._id) }, body: {} });
      assert.strictEqual(res.statusCode, 403, `${handler.name} ${user.role}`);
    }
  }
  assert.strictEqual(ret.status, 'Vendor Review');
  assert.strictEqual(returnCtl.canActOnReturn(ADMIN, ret), true);
  assert.strictEqual(returnCtl.canActOnReturn(VENDOR_A, ret), true);
});

test('C5 commission reversal: only that return\'s vendor and only unpaid, unlocked earnings', () => {
  const ret = { order: id(), vendor: VENDOR_A._id };
  const f = returnCtl.reversalFilter(ret);
  assert.strictEqual(f.order, ret.order);
  assert.strictEqual(f.vendor, VENDOR_A._id);
  assert.deepStrictEqual(f.status, { $in: ['Pending', 'Available'] });
  const src = fs.readFileSync(path.join(__dirname, '../../controllers/returnController.js'), 'utf8');
  assert.match(src, /Earning\.updateMany\(\s*reversalFilter\(item\)/);
});

/* ---------------- H5b: payouts ---------------- */
// In-memory Earning store with the same filter semantics the lock relies on.
const fakeEarnings = (rows) => ({
  rows,
  find(filter) {
    const out = rows.filter((r) => String(r.vendor) === String(filter.vendor) && r.status === filter.status).map((r) => ({ ...r }));
    return { sort: async () => out };
  },
  async findOneAndUpdate(filter, update) {
    await new Promise((r) => setImmediate(r)); // let racing requests interleave
    const row = rows.find((r) => String(r._id) === String(filter._id) && String(r.vendor) === String(filter.vendor) && r.status === filter.status);
    if (!row) return null;
    Object.assign(row, update.$set);
    return { ...row };
  },
});

test('H5b two payout requests at once never lock the same earning', async () => {
  const v = VENDOR_A._id;
  const store = fakeEarnings([100, 200, 300].map((n) => ({ _id: id(), vendor: v, status: 'Available', netEarning: n })));
  const [a, b] = await Promise.all([payoutCtl.lockEarnings(store, v, null), payoutCtl.lockEarnings(store, v, null)]);
  const ids = [...a.locked, ...b.locked].map((r) => String(r._id));
  assert.strictEqual(new Set(ids).size, ids.length, 'no earning in two payouts');
  assert.strictEqual(a.total + b.total, 600);
  assert.ok(store.rows.every((r) => r.status === 'Locked'));
  const again = await payoutCtl.lockEarnings(store, v, null);
  assert.strictEqual(again.locked.length, 0);
});

test('H5b a partial amount locks only whole earnings up to that amount', async () => {
  const v = VENDOR_A._id;
  const store = fakeEarnings([100, 200, 300].map((n) => ({ _id: id(), vendor: v, status: 'Available', netEarning: n })));
  const r = await payoutCtl.lockEarnings(store, v, 350);
  assert.strictEqual(r.total, 300);
  assert.deepStrictEqual(store.rows.map((x) => x.status), ['Locked', 'Locked', 'Available']);
});

test('H5b payout read: vendor own, admin all, others 403; bank details only for admin', async (t) => {
  const payout = { _id: id(), vendor: { _id: VENDOR_A._id, storeName: 'A' }, payoutNumber: 'P1', amount: 10, status: 'Pending', bankSnapshot: { accountNumber: '999' } };
  t.mock.method(Payout, 'findById', () => ({ populate: async () => payout }));
  const get = (user) => run(payoutCtl.getPayoutById, { user, params: { id: String(payout._id) } });
  assert.strictEqual((await get(VENDOR_B)).res.statusCode, 403);
  assert.strictEqual((await get(CUSTOMER)).res.statusCode, 403);
  const own = await get(VENDOR_A);
  assert.strictEqual(own.res.statusCode, 200);
  assert.strictEqual(own.res.body.data.bankSnapshot, undefined);
  const admin = await get(ADMIN);
  assert.strictEqual(admin.res.body.data.bankSnapshot.accountNumber, '999');
  assert.strictEqual((await run(payoutCtl.listPayouts, { user: CUSTOMER, query: {} })).res.statusCode, 403);
  assert.strictEqual((await run(payoutCtl.earningsSummary, { user: CUSTOMER, query: { vendorId: String(VENDOR_A._id) } })).res.statusCode, 403);
});

test('H5b request payout creates the payout from locked earnings only', async (t) => {
  const v = VENDOR_A._id;
  const rows = [100, 250].map((n) => ({ _id: id(), vendor: v, status: 'Available', netEarning: n }));
  const store = fakeEarnings(rows);
  t.mock.method(Vendor, 'findById', async () => ({ _id: v, kycStatus: 'Verified', storeName: 'A' }));
  t.mock.method(Earning, 'find', (f) => (f.status ? { ...store.find(f), then: (r) => Promise.resolve(store.rows.filter((x) => x.status === 'Available')).then(r) } : store.find(f)));
  t.mock.method(Earning, 'findOneAndUpdate', (f, u) => store.findOneAndUpdate(f, u));
  t.mock.method(Payout, 'findOne', () => ({ sort() { return this; }, select() { return this; }, lean: async () => null }));
  t.mock.method(Payout, 'countDocuments', async () => 0);
  const create = t.mock.method(Payout, 'create', async (d) => ({ ...d, _id: id(), populate: async function () { return this; } }));
  const { res } = await run(payoutCtl.requestPayout, { user: VENDOR_A, body: { amount: 120 } });
  assert.strictEqual(res.statusCode, 201, JSON.stringify(res.body));
  const doc = create.mock.calls[0].arguments[0];
  assert.strictEqual(doc.amount, 100);
  assert.deepStrictEqual(doc.earningIds.map(String), [String(rows[0]._id)]);
  assert.strictEqual(rows[0].status, 'Locked');
  assert.strictEqual(rows[1].status, 'Available');
  assert.strictEqual(res.body.data.bankSnapshot, undefined);
});

/* ---------------- M2: Shiprocket webhook ---------------- */
test('M2 webhook needs SHIPROCKET_WEBHOOK_TOKEN; unset is refused in production', async (t) => {
  const findOne = t.mock.method(Order, 'findOne', async () => null);
  const body = { awb: { $ne: null }, current_status: 'DELIVERED' };
  await withEnv({ NODE_ENV: 'production', SHIPROCKET_WEBHOOK_TOKEN: undefined }, async () => {
    assert.strictEqual((await run(shipCtl.shiprocketWebhook, { headers: {}, body })).res.statusCode, 401);
  });
  await withEnv({ SHIPROCKET_WEBHOOK_TOKEN: 'tok-123' }, async () => {
    assert.strictEqual((await run(shipCtl.shiprocketWebhook, { headers: { 'x-api-key': 'wrong' }, body })).res.statusCode, 401);
    assert.strictEqual((await run(shipCtl.shiprocketWebhook, { headers: {}, body })).res.statusCode, 401);
    assert.strictEqual(findOne.mock.callCount(), 0);
    const ok = await run(shipCtl.shiprocketWebhook, { headers: { 'x-api-key': 'tok-123' }, body });
    assert.strictEqual(ok.res.statusCode, 200);
  });
  // awb is cast to a string: an object can never become a query operator.
  assert.strictEqual(typeof findOne.mock.calls[0].arguments[0].awbCode, 'string');
});

test('M2 shipment tracking: owner customer, vendor of an item, or admin', async (t) => {
  const order = makeOrder();
  t.mock.method(Order, 'findById', async () => order);
  assert.strictEqual((await run(shipCtl.trackShipment, { user: OTHER_CUSTOMER, params: { orderId: 'x' } })).res.statusCode, 403);
  assert.strictEqual(shipCtl.canTrackOrder(CUSTOMER, order), true);
  assert.strictEqual(shipCtl.canTrackOrder(VENDOR_B, order), true);
  assert.strictEqual(shipCtl.canTrackOrder(ADMIN, order), true);
});

/* ---------------- M3: blocked accounts ---------------- */
test('M3 protect rejects a blocked customer or vendor with a valid token', async (t) => {
  const token = (role) => jwt.sign({ id: String(id()), role }, jwtSecret());
  t.mock.method(User, 'findById', () => query({ _id: 'u', role: 'user', isBlocked: true }));
  t.mock.method(Vendor, 'findById', () => query({ _id: 'v', role: 'vendor', isBlocked: true }));
  for (const role of ['user', 'vendor']) {
    const res = mkRes();
    let passed = false;
    await protect({ headers: { authorization: `Bearer ${token(role)}` } }, res, () => { passed = true; });
    assert.strictEqual(passed, false, role);
    assert.strictEqual(res.statusCode, 403, role);
  }
  t.mock.restoreAll();
  t.mock.method(User, 'findById', () => query({ _id: 'u', role: 'user', isBlocked: false }));
  let passed = false;
  await protect({ headers: { authorization: `Bearer ${token('user')}` } }, mkRes(), () => { passed = true; });
  assert.strictEqual(passed, true);
});

/* ---------------- M6, L2, L3, M9 ---------------- */
test('M6 incomplete orders: customers 403', async () => {
  assert.strictEqual((await run(incompleteCtl.listIncompleteOrders, { user: CUSTOMER })).res.statusCode, 403);
});

test('L2 no static test number or OTP in production, and no OTP in logs', async () => {
  await withEnv({ NODE_ENV: 'production', USE_DEFAULT_OTP: 'true' }, async () => {
    assert.strictEqual(isStaticOtpMode('9999988888'), false);
    assert.strictEqual(isStaticOtpMode('9876543210'), false);
  });
  const src = fs.readFileSync(path.join(__dirname, '../../controllers/userController.js'), 'utf8');
  assert.doesNotMatch(src, /OTP for \$\{mobile\} is \$\{otp\}/);
});

test('L3 JWT secret: required in production, dev fallback otherwise, no "secret123" left in code', async () => {
  await withEnv({ NODE_ENV: 'production', JWT_ACCESS_SECRET: undefined }, async () => {
    assert.throws(() => jwtSecret(), /JWT_ACCESS_SECRET/);
  });
  await withEnv({ NODE_ENV: 'production', JWT_ACCESS_SECRET: 'real' }, async () => assert.strictEqual(jwtSecret(), 'real'));
  for (const f of ['middlewares/authMiddleware.js', 'controllers/userController.js', 'controllers/vendorController.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../..', f), 'utf8'), /secret123/, f);
  }
});

test('M9 CORS allows only our own origins (and no-Origin app calls)', async () => {
  await withEnv({ NODE_ENV: 'production', SITE_URL: 'https://jaipurio.in', FRONTEND_URL: undefined }, async () => {
    for (const o of [undefined, 'https://jaipurio.in', 'https://www.jaipurio.in', 'https://jaipurio.sakha.cloud']) assert.strictEqual(isAllowedOrigin(o), true, o);
    for (const o of ['https://evil.com', 'https://jaipurio.in.evil.com', 'https://x.vercel.app', 'http://localhost:5173']) assert.strictEqual(isAllowedOrigin(o), false, o);
  });
  await withEnv({ NODE_ENV: 'development' }, async () => assert.strictEqual(isAllowedOrigin('http://localhost:5173'), true));
});

test('COD: optional Idempotency-Key is validated', () => {
  assert.strictEqual(orderCtl.readIdempotencyKey({ headers: {} }), null);
  assert.strictEqual(orderCtl.readIdempotencyKey({ headers: { 'idempotency-key': 'abc12345-xyz' } }), 'abc12345-xyz');
  assert.strictEqual(orderCtl.readIdempotencyKey({ headers: { 'idempotency-key': '{"$ne":1}' } }), undefined);
});
