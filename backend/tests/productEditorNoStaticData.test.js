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
