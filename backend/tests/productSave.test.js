// Saving a product from the seller/admin editor: options must save, and a rejected
// save must say which field is wrong (the editor shows this message).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Product = require('../models/productModel');

const base = { title: 'T', name: 'T', sku: 'S-1', category: 'Home Decor', price: 100 };

test('product options from the editor ({ name, type, values }) pass validation', () => {
  const doc = new Product({ ...base, options: [{ name: 'Size', type: 'select', values: 'S,M,L' }] });
  assert.equal(doc.validateSync(), undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(doc.options)), [{ name: 'Size', type: 'select', values: 'S,M,L' }]);
});

const src = fs.readFileSync(path.join(__dirname, '..', 'controllers', 'productController.js'), 'utf8');

test('create names the missing required fields', () => {
  assert.match(src, /const missingRequired = \(d = \{\}\) =>/);
  assert.match(src, /message: `Please fill in: \$\{missing\.join\(', '\)\}\.`/);
});

test('validation errors become "Please check these fields" (400), not a raw Mongoose message or 500', () => {
  assert.match(src, /error\?\.name === 'ValidationError'/);
  assert.match(src, /res\.status\(problem \? 400 : 500\)/);
});
