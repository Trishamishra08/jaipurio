// Mobile LCP (Owner's Work #318, #537): the storefront bundle must not carry the admin
// and vendor screens. App.jsx loads them with React.lazy, so they are separate files.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const app = fs.readFileSync(path.join(__dirname, '../../frontend/src/App.jsx'), 'utf8');

test('App.jsx has no static import of admin or vendor screens', () => {
  const eager = app.match(/^import\s+\w+\s+from\s+'\.\/components\/(admin|vendor)\/[^']+';/gm) || [];
  assert.deepStrictEqual(eager, []);
});

test('admin and vendor screens are lazy and routes sit inside Suspense', () => {
  assert.match(app, /const AdminAuthGuard = lazy\(\(\) => import\('\.\/components\/admin\/AdminAuthGuard'\)\);/);
  assert.match(app, /const VendorLayout = lazy\(\(\) => import\('\.\/components\/vendor\/VendorLayout'\)\);/);
  assert.match(app, /<Suspense fallback=\{null\}>\s*<Routes>/);
});
