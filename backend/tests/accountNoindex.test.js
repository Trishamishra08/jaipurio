// Customer screens (cart, checkout, orders, wishlist, profile, notifications) carry
// X-Robots-Tag noindex from nginx, like login/register (Owner's Work #457, #464).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const conf = fs.readFileSync(path.join(__dirname, '../../frontend/nginx.conf'), 'utf8');

test('account location matches customer screens and sends noindex', () => {
  const line = conf.split(/\r?\n/).find((l) => l.includes('location ~ ^/((login|register|signup)'));
  assert.ok(line, 'account location present');
  const re = new RegExp(line.trim().replace(/^location ~ /, '').replace(/ \{$/, ''));
  for (const p of ['/login', '/register/', '/checkout', '/checkout/abc', '/orders', '/orders/tracking', '/wishlist', '/profile', '/cart', '/notifications']) assert.ok(re.test(p), p);
  for (const p of ['/home', '/shop', '/products/x', '/blog/orders', '/order', '/carts']) assert.ok(!re.test(p), p);
  const block = conf.slice(conf.indexOf(line), conf.indexOf('}', conf.indexOf(line)));
  assert.match(block, /X-Robots-Tag "noindex, follow" always/);
});
