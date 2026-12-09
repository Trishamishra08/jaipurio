// When the admin (or seller) changes an order's status or shipment, the customer is told.
// Run: npm test   (no database: models and notify() are stubbed)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const resolve = (p) => require.resolve(path.join(__dirname, '..', p));
const stub = (file, exports) => {
  require.cache[resolve(file)] = { id: resolve(file), filename: resolve(file), loaded: true, exports };
};

const sent = [];
let current = null;
const empty = { find: async () => [], findOne: async () => null, findById: async () => null, updateMany: async () => ({}), create: async (d) => d };

stub('models/orderModel.js', { findById: async () => current });
stub('models/earningModel.js', empty);
stub('models/productModel.js', empty);
stub('models/vendorModel.js', empty);
stub('models/affiliateEarningModel.js', empty);
stub('models/affiliateModel.js', empty);
stub('controllers/shipping.controller.js', { processShiprocketOrder: async () => {} });
stub('services/notify.js', { notify: (n) => { sent.push(n); }, orderRef: (o) => o.orderNumber });

const flow = require('../controllers/orderFlowController');

const ADMIN = { _id: 'admin1', role: 'admin' };
const makeOrder = (extra = {}) => ({
  _id: 'o1',
  orderNumber: '00000383',
  user: 'cust1',
  orderStatus: 'Processing',
  shipment: { number: 'SHP-1', status: 'Not created' },
  orderItems: [{ _id: 'i1', status: 'Pending' }],
  save: async () => {},
  ...extra,
});
const run = async (handler, body = {}) => {
  sent.length = 0;
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ user: ADMIN, params: { id: 'o1' }, body }, res);
  return res;
};

test('admin shipment change: Processing, Dispatched and Delivered each notify the customer once', async () => {
  for (const [status, event] of [['Processing', 'order.accepted'], ['Dispatched', 'order.shipped'], ['Delivered', 'order.delivered']]) {
    current = makeOrder({ shipment: { number: 'SHP-1', status: 'Not created' } });
    const res = await run(flow.updateShipmentTrack, { status });
    assert.equal(res.statusCode, 200, status);
    assert.deepEqual(sent.map((n) => [n.event, n.to.userId]), [[event, 'cust1']], status);
  }
});

test('saving the same shipment status again does not notify twice', async () => {
  current = makeOrder({ shipment: { number: 'SHP-1', status: 'Dispatched' } });
  await run(flow.updateShipmentTrack, { status: 'Dispatched', note: 'packed well' });
  assert.equal(sent.length, 0);
});

test('admin order-status change to Completed tells the customer it was delivered', async () => {
  current = makeOrder({ orderStatus: 'Processing' });
  await run(flow.updateOrderTrack, { orderStatus: 'Completed' });
  assert.deepEqual(sent.map((n) => n.event), ['order.delivered']);
});

test('Complete order action notifies, but not when Delivered was already sent', async () => {
  current = makeOrder({ orderStatus: 'Processing', isDelivered: false });
  await run(flow.completeOrder);
  assert.deepEqual(sent.map((n) => [n.event, n.to.userId]), [['order.delivered', 'cust1']]);

  current = makeOrder({ orderStatus: 'Processing', isDelivered: true });
  await run(flow.completeOrder);
  assert.equal(sent.length, 0);

  current = makeOrder({ orderStatus: 'Completed' });
  await run(flow.completeOrder);
  assert.equal(sent.length, 0);
});
