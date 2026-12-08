// Seller stays signed in when the app is closed and opened again: the login page sends a
// seller who still holds a valid login to the dashboard; only an expired token signs out.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..', 'frontend', 'src');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('login page redirects a signed-in seller to the dashboard', () => {
  const src = read('components/vendor/VendorLogin.jsx');
  assert.match(src, /if \(hasVendorSession\(\)\) return <Navigate to=\{`\/vendor\$\{location\.search\}`\} replace \/>;/);
});

test('dashboard guard uses the same session check', () => {
  assert.match(read('components/vendor/VendorAuthGuard.jsx'), /const isVendorAuthenticated = hasVendorSession\(\);/);
});

test('session check: localStorage (kept after closing the app), expired token cleared', () => {
  const src = read('utils/vendorSession.js');
  assert.match(src, /localStorage\.getItem\('vendor_auth'\) !== 'true'/);
  assert.match(src, /if \(exp && exp <= Date\.now\(\)\) \{\s*clearVendorSession\(\);/);
  assert.doesNotMatch(src, /sessionStorage/);
});
