// Owner's Work rows, 4 Dec 2026: QA product hidden, home page at "/", sitemap only lists indexable pages,
// blog Quick Answer in the server HTML.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { LIVE_PRODUCT, isTestProduct } = require('../utils/liveProduct');

const read = (p) => fs.readFileSync(path.join(__dirname, p), 'utf8');

test('QA test listings are not live products', () => {
  assert.ok(isTestProduct({ sku: 'QA-TEST-GANESHA-001' }));
  assert.ok(!isTestProduct({ sku: 'MARBLE-GANESHA-12' }));
  assert.ok(!isTestProduct({}));
  assert.ok(LIVE_PRODUCT.sku.$not.test('QA-TEST-GANESHA-001'));
  assert.ok(!LIVE_PRODUCT.sku.$not.test('JP-1001'));
});

test('sitemap: home is "/", noindex records and QA products are left out, CMS pages are listed', () => {
  const src = read('../routes/sitemapRoutes.js');
  assert.match(src, /\['\/', '\/shop', '\/blog', '\/contact'\]/);
  assert.doesNotMatch(src, /'\/home'/);
  assert.match(src, /'seo\.advanced\.noIndex': \{ \$ne: true \}/);
  assert.match(src, /Product\.find\(\{ \.\.\.LIVE_PRODUCT, \.\.\.INDEXABLE \}\)/);
  assert.match(src, /Blog\.find\(\{ status: 'Published', \.\.\.INDEXABLE \}\)/);
  assert.match(src, /'sitemap-pages\.xml'/);
});

test('product page API hides QA listings from shoppers', () => {
  assert.match(read('../controllers/productController.js'), /isTestProduct\(product\) \|\| \(product\.lifecycle/);
});

test('language-prefixed URLs (/fr, /de) never enter a sitemap and stay 301 (real pages) or 410', () => {
  const conf = read('../../frontend/nginx.conf');
  assert.match(conf, /\(fr\|de\|[^)]*\)\/products\/\(\[a-z0-9-\]\+\)\/\?\$ \{\s*return 301 https:\/\/\$host\/products\/\$2;/);
  assert.match(conf, /\(fr\|de\|[^)]*\)\(\/\|\$\) \{\s*return 410;/);
  assert.doesNotMatch(read('../routes/sitemapRoutes.js'), /\/(fr|de)\//);
});
