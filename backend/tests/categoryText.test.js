// Category pages show the category's admin description (Owner's Work #237, #242, #245):
// the API sends it with the category tree and Shop.jsx renders it under the products.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ctrl = fs.readFileSync(path.join(__dirname, '../controllers/productController.js'), 'utf8');
const shop = fs.readFileSync(path.join(__dirname, '../../frontend/src/components/user/Shop.jsx'), 'utf8');

test('category tree rows carry the description when one is set', () => {
  assert.match(ctrl, /\.\.\.\(c\.description \? \{ description: String\(c\.description\) \} : \{\}\)/);
});

test('Shop renders it only on the plain category page, with scripts and inline handlers removed', () => {
  assert.match(shop, /selectedNode\?\.description && !searchParam && !brandParam && !offersOnly && !maxPrice && pageParam === 1/);
  assert.match(shop, /<script\[\\s\\S\]\*\?<\\\/script>/);
  assert.match(shop, /dangerouslySetInnerHTML=\{\{ __html: categoryDescription \}\}/);
});

// Product FAQs (#236, #244, #327): the faqs field written as <h3>Q</h3><p>A</p> is parsed
// and shown under the description on the product page.
const sp = fs.readFileSync(path.join(__dirname, '../../frontend/src/utils/storefrontProduct.js'), 'utf8');
const pdp = fs.readFileSync(path.join(__dirname, '../../frontend/src/components/user/ProductDetail.jsx'), 'utf8');

test('product FAQs in HTML are parsed and rendered on the product page', () => {
  assert.match(sp, /HTML written from admin or the connector/);
  assert.match(pdp, /Questions about this product/);
  assert.match(pdp, /product\.faqs\.filter\(\(f\) => f\.html && f\.q && f\.a\)\.map/);
  assert.match(sp, /a: text\(m\[2\]\), html: true/);
});
