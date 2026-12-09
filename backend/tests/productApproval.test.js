// Admin approves or rejects seller products from the product list / "Pending products" page.
// A rejection must carry the admin's own reason (the seller sees it), never a made-up one.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const ctrl = read('backend/controllers/productController.js');
const routes = read('backend/routes/productRoutes.js');
const list = read('frontend/src/components/admin/ecommerce/AdminEcommerceProducts.jsx');
const nav = read('frontend/src/data/adminNav.js');
const app = read('frontend/src/App.jsx');

test('only admins can change a product status', () => {
  assert.match(routes, /router\.put\('\/:id\/status', protect, authorize\('admin'\), updateProductStatus\);/);
});

test('reject needs a reason; no default reason is invented', () => {
  assert.match(ctrl, /if \(lifecycle === 'Rejected' && !rejectReason\) \{\s*return res\.status\(400\)/);
  assert.doesNotMatch(ctrl, /Needs better images/);
});

test('approving or rejecting from the edit page (Status + Save) also tells the seller', () => {
  const body = ctrl.slice(ctrl.indexOf('const updateProduct = async'));
  assert.match(body, /const wasLifecycle = product\.lifecycle;/);
  assert.match(body, /req\.user\.role === 'admin' && product\.vendor && product\.lifecycle !== wasLifecycle\s*&& \['Published', 'Rejected'\]\.includes\(product\.lifecycle\)/);
  assert.match(body, /event: 'vendor\.product_status',\s*to: \{ vendorId: product\.vendor \}/);
});

test('product list has Approve / Reject, and a separate Pending products page exists', () => {
  assert.match(list, /setStatus\(row, 'Published'\)/);
  assert.match(list, /setStatus\(row, 'Rejected'\)/);
  assert.match(list, /api\.put\(`\/products\/\$\{row\.id\}\/status`, \{ lifecycle, rejectReason \}\)/);
  assert.match(nav, /\{ title: 'Pending products', path: '\/admin\/ecommerce\/pending-products', badgeKey: 'pendingProducts' \}/);
  assert.match(app, /path="\/admin\/ecommerce\/pending-products" element=\{<AdminEcommerceProducts pendingOnly \/>\}/);
});
