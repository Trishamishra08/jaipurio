const test = require('node:test');
const assert = require('node:assert/strict');
const { withGaTag } = require('../utils/seoShell');

const SHELL = '<html><head><title>x</title></head><body><div id="root"></div></body></html>';
const TAG = 'https://www.googletagmanager.com/gtag/js?id=G-EFCWDL7Y3K';

test('GA4 tag goes into the server HTML head once, on the live host only', () => {
  const html = withGaTag(SHELL, 'g-efcwdl7y3k', 'jaipurio.in');
  assert.equal(html.split(TAG).length - 1, 1);
  assert.match(html, /<script async src="[^"]+G-EFCWDL7Y3K"><\/script>\s*<\/head>/);
  assert.equal(withGaTag(html, 'G-EFCWDL7Y3K', 'www.jaipurio.in').split(TAG).length - 1, 1);
});

test('no GA4 tag on staging, without an ID, or with the placeholder ID', () => {
  assert.equal(withGaTag(SHELL, 'G-EFCWDL7Y3K', 'jaipurio.sakha.cloud'), SHELL);
  assert.equal(withGaTag(SHELL, '', 'jaipurio.in'), SHELL);
  assert.equal(withGaTag(SHELL, 'G-XXXXXXXXXX', 'jaipurio.in'), SHELL);
  assert.equal(withGaTag(SHELL, 'G-1"><script>', 'jaipurio.in'), SHELL);
});
