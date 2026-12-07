const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const conf = fs.readFileSync(path.join(__dirname, '../../frontend/security-headers.conf'), 'utf8');
const header = (name) => (conf.match(new RegExp(`add_header ${name} "([^"]*)" always;`)) || [])[1];

test('nginx sends the safe security headers', () => {
  assert.equal(header('X-Content-Type-Options'), 'nosniff');
  assert.equal(header('X-Frame-Options'), 'SAMEORIGIN');
  assert.equal(header('Referrer-Policy'), 'strict-origin-when-cross-origin');
});

test('CSP limits framing, plugins, base and forms but never blocks loading', () => {
  const csp = header('Content-Security-Policy');
  assert.equal(
    csp,
    "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self' https:; upgrade-insecure-requests",
  );
  assert.doesNotMatch(csp, /default-src|script-src|style-src|img-src|connect-src|frame-src/);
});

test('Express hides X-Powered-By', () => {
  const index = fs.readFileSync(path.join(__dirname, '../index.js'), 'utf8');
  assert.match(index, /app\.disable\('x-powered-by'\)/);
});

test('HSTS covers subdomains, Permissions-Policy is set, CSP-Report-Only is present and not enforced', () => {
  assert.equal(header('Strict-Transport-Security'), 'max-age=31536000; includeSubDomains');
  assert.equal(header('Permissions-Policy'), 'camera=(), microphone=(), geolocation=(self), payment=(self)');
  const ro = header('Content-Security-Policy-Report-Only');
  assert.match(ro, /frame-ancestors 'self'/);
  for (const host of ['googletagmanager.com', 'connect.facebook.net', 'checkout.razorpay.com', 'sdk.cashfree.com']) {
    assert.ok(ro.includes(host), host);
  }
  assert.equal(header('Content-Security-Policy'), "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self' https:; upgrade-insecure-requests");
});
