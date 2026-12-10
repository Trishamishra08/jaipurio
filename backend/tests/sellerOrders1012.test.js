const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { itemQty, itemTotal } = require('../services/orderNotifications');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', '..', rel), 'utf8');

test('seller new-order notification counts qty (orders store `qty`, not `quantity`) and the charged line total', () => {
  const two = { qty: 2, price: 499, lineTotal: 998 };
  assert.equal(itemQty(two), 2);
  assert.equal(itemTotal(two), 998);
  assert.equal(itemTotal({ qty: 3, price: 100 }), 300); // older rows without lineTotal
  const src = read('backend/services/orderNotifications.js');
  assert.doesNotMatch(src, /Number\(i\.quantity\) \|\| 1/);
});

test('dashboard "Orders waiting accept" uses the live server count shared with the badge', () => {
  const home = read('frontend/src/components/vendor/VendorHome.jsx');
  assert.match(home, /const waitingAccept = useVendorAwaitingCount\(\);/);
  assert.doesNotMatch(home, /o\.orderStatus === 'Payment Confirmed'/);
  const hook = read('frontend/src/utils/useVendorAwaitingCount.js');
  assert.match(hook, /'\/orders\/vendor\/awaiting-count'/);
  assert.match(hook, /visibilitychange/);
});

test('seller panel pops up on a new order (app and website), independent of push permission', () => {
  const layout = read('frontend/src/components/vendor/VendorLayout.jsx');
  assert.match(layout, /if \(before != null && awaitingCount > before\)/);
  assert.match(layout, /navigate\('\/vendor\/order-approval'\)/);
});

test('seller Orders: cards instead of a table, with an Accept button for waiting orders', () => {
  const orders = read('frontend/src/components/vendor/VendorOrders.jsx');
  assert.doesNotMatch(orders, /<table/);
  assert.match(orders, /api\.put\(`\/orders\/\$\{order\._id\}\/accept`\)/);
  assert.match(orders, /\{waiting && acceptButton\(order, 'Accept'\)\}/);
  assert.match(orders, /Qty \{Number\(item\.qty\) \|\| 0\}/);
});

test('app start: the first page is decided before React draws (no login flash when signed in)', () => {
  const main = read('frontend/src/main.jsx');
  assert.match(main, /pathname === '\/login' && localStorage\.getItem\('customer_token'\)/);
  assert.match(main, /pathname === '\/' && needsLogin\(\)/);
  assert.ok(main.indexOf('replaceState') < main.indexOf('createRoot('));
});
