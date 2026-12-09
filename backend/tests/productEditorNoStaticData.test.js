// The admin and seller product editors show and save exactly what the product holds.
// They used to load a sample product (White Marble Tulsi Pot) and template copy/FAQs, and
// replaced short descriptions with template text on save, so edits looked lost.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const admin = read('frontend/src/components/admin/ecommerce/AdminEcommerceProductEdit.jsx');
const seller = read('frontend/src/components/vendor/VendorProductEdit.jsx');
const ctrl = read('backend/controllers/productController.js');

test('admin editor: no sample product, sample copy or sample FAQs', () => {
  for (const s of ['JAI-HD-MTP-001', 'White Marble Tulsi Pot', 'SEED_FAQS', 'buildSeed', 'isStubHtml',
    'resolveFallbackProduct', '/planter.png', 'Makrana Artisans Guild', 'Jaipur Crafts Flagship', 'VAT (10%)']) {
    assert.ok(!admin.includes(s), `admin editor still contains ${s}`);
  }
});

test('admin editor saves description, content and storehouse setting as entered', () => {
  assert.match(admin, /description: descriptionHtml,\s*content: contentHtml,/);
  assert.match(admin, /setStorehouseManagement\(product\.trackQuantity !== false\)/);
  assert.match(admin, /setFaqs\(parseFaqsFromProduct\(product\.faqs\) \|\| \[\]\)/);
  // An edit page that failed to load must not save (it would create a new product).
  assert.match(admin, /if \(!isCreate && \(!loaded \|\| !mongoId\)\)/);
  assert.match(admin, /<option value="Pending Approval">/);
  assert.doesNotMatch(admin, /<option value="Pending">/);
});

test('seller editor does not swap short text for template copy', () => {
  assert.ok(!/buildSeed|isStubHtml|Jaipur WH-1/.test(seller));
  assert.match(seller, /description: descriptionHtml,\s*content: contentHtml,/);
});

test('editors (admin / owning seller) get description and content as saved', () => {
  assert.match(ctrl, /const injectStock = async \(products, \{ list = false, rawCopy = false \} = \{\}\)/);
  assert.match(ctrl, /\} else if \(!rawCopy\) \{/);
  assert.match(ctrl, /injectStock\(product, \{ rawCopy: ownerOrAdmin \}\)/);
});

test('seller can open their own unpublished product (no 404): vendor is populated, so compare its _id', () => {
  const body = ctrl.slice(ctrl.indexOf('const getProductById = async'), ctrl.indexOf('const getRelatedProducts'));
  assert.ok(body.length > 100);
  assert.doesNotMatch(body, /product\.vendor\?\.toString\(\)/);
  assert.match(body, /String\(product\.vendor\?\._id \|\| product\.vendor\) === String\(req\.user\._id\)/);
  assert.match(body, /&& !ownerOrAdmin\) \{\s*return res\.status\(404\)/);
});

test('seller products page: cards with Edit and Delete, no table', () => {
  const page = read('frontend/src/components/vendor/VendorProducts.jsx');
  assert.doesNotMatch(page, /<table/);
  assert.match(page, /\/vendor\/add-product\?id=\$\{id\}/);
  assert.match(page, /await deleteProduct\(id\)/);
  assert.doesNotMatch(seller, /fetchAdminProducts/);
});

test('product video: saved (https only), editable by seller and admin, shown on the product page', () => {
  const Product = require('../models/productModel');
  const doc = new Product({ title: 'T', name: 'T', sku: 'V-1', category: 'C', price: 1, video: 'https://youtu.be/dQw4w9WgXcQ' });
  assert.equal(doc.video, 'https://youtu.be/dQw4w9WgXcQ');
  assert.match(ctrl, /\.\.\.\(body\.video !== undefined \? \{ video: cleanVideoUrl\(body\.video\) \} : \{\}\)/);
  assert.match(ctrl, /const cleanVideoUrl = \(v\) =>/);
  for (const src of [admin, seller]) {
    assert.match(src, /<ProductVideoField value=\{video\} onChange=\{setVideo\} \/>/);
    assert.match(src, /setVideo\(product\.video \|\| ''\)/);
  }
  assert.match(read('frontend/src/components/user/ProductDetail.jsx'), /<ProductVideoPlayer url=\{product\.video\}/);
});

test('storehouse management starts off; an explicit "not tracked" reaches the inventory', () => {
  assert.match(seller, /const \[storehouseManagement, setStorehouseManagement\] = useState\(false\);/);
  assert.match(admin, /const \[storehouseManagement, setStorehouseManagement\] = useState\(false\);/);
  assert.match(ctrl, /const trackQuantity = typeof extra\.trackQuantity === 'boolean' \? extra\.trackQuantity : product\.trackQuantity !== false;/);
});

test('no made-up warehouse', () => {
  const Product = require('../models/productModel');
  assert.equal(new Product({}).warehouse, '');
  const { serializeProduct } = require('../utils/marketplace');
  assert.equal(serializeProduct({ _id: 'x', name: 'n' }, null).warehouse, '');
});

test('create and each product get a fresh form (no fields carried over from the last product)', () => {
  const app = read('frontend/src/App.jsx');
  assert.match(app, /path="\/admin\/ecommerce\/products\/edit\/:id" element=\{<FreshProductEdit \/>\}/);
  assert.match(app, /return <AdminEcommerceProductEdit key=\{id\} \/>;/);
  assert.match(app, /path="\/admin\/ecommerce\/products\/create" element=\{<AdminEcommerceProductEdit key="create" \/>\}/);
  const sellerPage = read('frontend/src/components/vendor/VendorAddProduct.jsx');
  assert.match(sellerPage, /<VendorProductEdit key=\{id \|\| 'create'\} productId=\{id\} \/>/);
});
