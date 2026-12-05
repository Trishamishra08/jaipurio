const test = require('node:test');
const assert = require('node:assert/strict');
const { toPublicProduct } = require('../controllers/productController');

const base = {
  _id: 'p1', name: 'Vase', slug: 'vase', price: 500, salePrice: 400, image: '/a.jpg', images: ['/a.jpg', '/b.jpg'],
  description: '<p>long</p>', content: '<p>longer</p>', faqs: 'Q: x', seo: { general: {} }, careInstructions: 'dust',
  costPerItem: 120, rejectReason: 'blurry', warehouse: 'Jaipur WH-1', admin: { name: 'Owner' }, lowStock: true, barcode: '890',
  vendor: { _id: 'v1', storeName: 'Kumbh', fullName: 'Ram Lal', phone: '999' }, trackQuantity: true, stock: 5, stockStatus: 'In Stock',
};

test('public product hides internal fields but keeps barcode', () => {
  const out = toPublicProduct(base);
  for (const k of ['costPerItem', 'rejectReason', 'warehouse', 'admin', 'lowStock']) assert.equal(out[k], undefined, k);
  assert.equal(out.barcode, '890');
  assert.deepEqual(out.vendor, { _id: 'v1', storeName: 'Kumbh' });
  assert.equal(out.available, true);
});

test('tracked stock at 0 with no variant stock is out of stock', () => {
  assert.equal(toPublicProduct({ ...base, stock: 0 }).available, false);
  assert.equal(toPublicProduct({ ...base, stock: 0 }).stockStatus, 'Out of Stock');
  assert.equal(toPublicProduct({ ...base, stock: 0, variants: [{ stock: 2 }] }).available, true);
  assert.equal(toPublicProduct({ ...base, stock: 0, trackQuantity: false }).available, true);
  assert.equal(toPublicProduct({ ...base, stockStatus: 'Out of Stock' }).available, false);
});

test('view=card keeps only card fields and the first image', () => {
  const out = toPublicProduct(base, { card: true });
  for (const k of ['description', 'content', 'faqs', 'seo', 'careInstructions']) assert.equal(out[k], undefined, k);
  assert.deepEqual(out.images, ['/a.jpg']);
  assert.equal(out.salePrice, 400);
  assert.equal(out.slug, 'vase');
});
