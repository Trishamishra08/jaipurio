// Order approval: COD orders and paid orders both wait for approval; sellers and admins
// get a separate "Order approval" page, a badge and a notification that opens the order.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { AWAITING_APPROVAL_QUERY, isAwaitingApproval } = require('../constants/flow');
const { EVENTS } = require('../services/notificationEvents');

const root = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('waiting for approval = paid online, or Cash on Delivery just placed', () => {
  assert.equal(isAwaitingApproval({ orderStatus: 'Payment Confirmed', paymentMethod: 'Online' }), true);
  assert.equal(isAwaitingApproval({ orderStatus: 'Order Placed', paymentMethod: 'COD' }), true);
  assert.equal(isAwaitingApproval({ orderStatus: 'Order Placed', paymentMethod: 'Online' }), false); // not paid yet
  assert.equal(isAwaitingApproval({ orderStatus: 'Processing', paymentMethod: 'COD' }), false);
  assert.deepEqual(AWAITING_APPROVAL_QUERY, {
    $or: [{ orderStatus: 'Payment Confirmed' }, { orderStatus: 'Order Placed', paymentMethod: 'COD' }],
  });
});

test('admin badge counts COD orders too; seller has its own count route', () => {
  assert.match(read('backend/controllers/adminController.js'), /Order\.countDocuments\(require\('\.\.\/constants\/flow'\)\.AWAITING_APPROVAL_QUERY\)/);
  const routes = read('backend/routes/orderRoutes.js');
  assert.match(routes, /router\.get\('\/vendor\/awaiting-count', protect, authorize\('vendor'\), getVendorAwaitingCount\);/);
  // must come before '/:id', or "vendor" would be read as an order id
  assert.ok(routes.indexOf("'/vendor/awaiting-count'") < routes.indexOf("router.get('/:id'"));
  assert.match(read('backend/controllers/orderController.js'), /countDocuments\(\{ 'orderItems\.vendor': req\.user\._id, \.\.\.AWAITING_APPROVAL_QUERY \}\)/);
});

test('notifications open the approval pages', () => {
  assert.equal(EVENTS['vendor.order_new'].link({ orderId: 'o1' }), '/vendor/order-approval?order=o1');
  assert.equal(EVENTS['vendor.order_new'].title({}), 'New order: please approve');
  assert.equal(EVENTS['admin.order_new'].link({}), '/admin/ecommerce/order-approval');
  assert.equal(EVENTS['admin.order_new'].link({ orderId: 'o1' }), '/admin/ecommerce/orders/edit/o1');
  assert.match(read('backend/services/orderNotifications.js'), /orderId: String\(id\),/);
});

test('frontend: approval pages, menu items, no fake success on order actions', () => {
  const app = read('frontend/src/App.jsx');
  assert.match(app, /path="\/admin\/ecommerce\/order-approval" element=\{<AdminOrderApproval \/>\}/);
  assert.match(app, /path="order-approval" element=\{<VendorOrderApproval \/>\}/);
  assert.match(read('frontend/src/data/adminNav.js'), /\{ title: 'Order approval', path: '\/admin\/ecommerce\/order-approval', badgeKey: 'pendingOrders' \}/);
  assert.match(read('frontend/src/components/vendor/VendorLayout.jsx'), /\{ name: 'Order approval', path: '\/vendor\/order-approval'/);
  const mapi = read('frontend/src/utils/marketplaceApi.js');
  assert.match(mapi, /export const acceptOrder = async \(order\) => unwrap\(await api\.put\(`\/orders\/\$\{orderKey\(order\)\}\/accept`\)\);/);
  assert.doesNotMatch(mapi, /orderStatus: 'Processing',\s*shipment:/); // the old fake "accepted" fallback
  const details = read('frontend/src/components/shared/OrderDetails.jsx');
  assert.match(details, /order\.orderStatus === 'Order Placed' && order\.paymentMethod === 'COD'/);
  assert.match(details, /const email = viewer === 'admin' \?/); // sellers do not see the customer's email
  // admin order page: Accept only when the order is really waiting, and no sample picture
  const edit = read('frontend/src/components/admin/ecommerce/AdminEcommerceOrderEdit.jsx');
  assert.ok(edit.includes('const canAccept = isAwaitingApproval(order);'));
  assert.ok(!edit.includes('/planter.png'));
});
