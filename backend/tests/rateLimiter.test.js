const test = require('node:test');
const assert = require('node:assert/strict');
const { classify } = require('../middlewares/rateLimiter');

const req = (method, url) => ({ method, originalUrl: url });

// 23 Nov 2026: an audit crawl of 80 product pages got the bare index.html for 63 of
// them (no H1, no canonical). nginx falls back to the SPA when /api/seo-shell answers
// 429, and seo-shell sat in the 120/min "app" tier. It is a public page read like
// /api/products, so it uses the public tier.
test('seo-shell page reads use the public tier, not the 120/min app tier', () => {
  assert.equal(classify(req('GET', '/api/seo-shell')), 'public');
  assert.equal(classify(req('GET', '/api/seo-shell?path=/products/x')), 'public');
});

test('logins, OTP and admin reads keep their tight tiers', () => {
  assert.equal(classify(req('POST', '/api/users/login')), 'auth');
  assert.equal(classify(req('POST', '/api/users/send-otp')), 'otp');
  assert.equal(classify(req('GET', '/api/products/admin/list')), 'app');
  assert.equal(classify(req('POST', '/api/seo-shell')), 'app');
});
