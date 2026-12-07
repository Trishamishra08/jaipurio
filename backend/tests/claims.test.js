// Owner, 2 Dec 2026 (#88 #89 #593 #719 #723 #725): untrue claims are removed from product
// text, meta, FAQs and the product-page trust list. Frontend and backend lists must match.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stripClaimsHtml, stripClaimsText, hasClaim, CLAIM_PATTERNS } = require('../utils/claims');
const { pageFor } = require('../routes/seoShellRoutes');

test('frontend and backend claim lists are the same', () => {
  const fe = fs.readFileSync(path.join(__dirname, '../../frontend/src/utils/claims.js'), 'utf8');
  const list = (src) => src.slice(src.indexOf('CLAIM_PATTERNS = ['), src.indexOf('];', src.indexOf('CLAIM_PATTERNS = [')));
  const be = fs.readFileSync(path.join(__dirname, '../utils/claims.js'), 'utf8');
  assert.equal(list(fe), list(be));
  assert.ok(CLAIM_PATTERNS.length >= 15);
});

test('every claim from the owner list is caught', () => {
  for (const s of ['4.9/5 (3,847 reviews)', 'Loved by 15,000+ families', 'Since 25 years', 'Lifetime guarantee', 'Price match promise',
    'Artisan Certified', 'Ships within 24-48 hours', 'Transit damage guarantee', 'Up to 93% off', 'Trusted by 10,000+ customers',
    'Free shipping', '30-day satisfaction guarantee', 'Money-back promise']) assert.ok(hasClaim(s), s);
  for (const s of ['Hand carved in Jaipur', 'Cotton, sizes S to XXXL', 'Rs 4,499', '14-day returns']) assert.ok(!hasClaim(s), s);
});

test('HTML blocks with a claim are dropped, the rest kept', () => {
  const html = '<p>Turquoise cotton Pathani suit.</p><ul><li>Sizes S to XXXL</li><li>📦 Cultural packaging &amp; free shipping</li><li>💯 30-day satisfaction guarantee</li></ul><p>Trusted by 10,000+ culturally proud customers.</p>';
  const out = stripClaimsHtml(html);
  assert.match(out, /Turquoise cotton/);
  assert.match(out, /Sizes S to XXXL/);
  assert.doesNotMatch(out, /free shipping|30-day|10,000/i);
  assert.equal(stripClaimsText('Cotton suit. Free shipping across India! Sizes S to XXXL.'), 'Cotton suit. Sizes S to XXXL.');
});

test('product server HTML has no claim in text or meta description', async () => {
  const q = (v) => { const o = { select: () => o, sort: () => o, limit: () => o, lean: async () => v }; return o; };
  const product = { _id: 'p1', name: 'Pathani Suit', slug: 'pathani-suit', description: '<p>Cotton suit.</p><ul><li>Free shipping</li><li>Sizes S to XXXL</li></ul>', seo: { general: { metaDescription: 'Cotton Pathani suit. 30-day satisfaction guarantee.' } } };
  const m = { Product: { findOne: () => q(product), find: () => q([]) }, Category: { findOne: () => q(null) } };
  const page = await pageFor('/products/pathani-suit', m);
  assert.equal(page.description, 'Cotton Pathani suit.');
  assert.ok(page.text.every((t) => !/free shipping/i.test(t)));
});

test('product page: trust list filtered, no invented template copy', () => {
  const fe = (f) => fs.readFileSync(path.join(__dirname, '../../frontend/src', f), 'utf8');
  assert.match(fe('components/user/ProductDetail.jsx'), /trustItems = \(pageCfg\.trust\.items \|\| \[\]\)\.filter\(\(item\) => !hasClaim/);
  assert.doesNotMatch(fe('data/productPageDefaults.js'), /title: '(Free Shipping|Artisan Certified)'|text: 'Transit damage/);
  assert.doesNotMatch(fe('utils/storefrontProduct.js'), /<li>Trusted by families|buildDescriptionHtml/);
  assert.doesNotMatch(fe('components/user/HomeAfterCategory.jsx'), />\s*Limited Time\s*<|Ends soon\.|Festive Flash Sale —/);
});
