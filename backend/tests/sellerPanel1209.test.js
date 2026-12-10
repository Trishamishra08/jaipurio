// Seller panel QA fixes (9 Dec 2026): one "Seller account approved" per seller, no
// subscription plan picker, and a header search that really searches.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('approving a seller notifies once, even when Approve is clicked many times', () => {
  const ctrl = read('backend/controllers/vendorController.js');
  const body = ctrl.slice(ctrl.indexOf('const approveVendor = async'), ctrl.indexOf('// @desc    Block a vendor'));
  assert.match(body, /Vendor\.findOneAndUpdate\(\s*\{ _id: vendor\._id, isApproved: \{ \$ne: true \} \}/);
  assert.match(body, /if \(firstApproval\) \{\s*notify\(\{ event: 'vendor\.approved'/);
});

test('seller settings and storefront have no subscription plan', () => {
  const settings = read('frontend/src/components/vendor/VendorSettings.jsx');
  const storefront = read('frontend/src/components/vendor/VendorStorefront.jsx');
  assert.doesNotMatch(settings, /subscription plan|PLANS|handleField\('plan'\)|billing cycle/);
  assert.doesNotMatch(storefront, /<span>Plan<\/span>|Change your plan/);
  // Save stays on the page after the plan card is gone.
  assert.match(settings, /onClick=\{handleSave\}/);
});

test('seller header search opens the Products page filtered by name or SKU', () => {
  const layout = read('frontend/src/components/vendor/VendorLayout.jsx');
  const products = read('frontend/src/components/vendor/VendorProducts.jsx');
  assert.doesNotMatch(layout, /Search overlay coming/);
  assert.match(layout, /navigate\(q \? `\/vendor\/products\?q=\$\{encodeURIComponent\(q\)\}` : '\/vendor\/products'\)/);
  assert.match(products, /const query = \(params\.get\('q'\) \|\| ''\)\.trim\(\);/);
  assert.match(products, /item\.sku/);
});

test('app opened on /login while signed in goes straight on, without drawing the login form', () => {
  const auth = read('frontend/src/components/user/Auth.jsx');
  assert.match(auth, /const \[signedInOnOpen\] = useState\(\(\) => \{/);
  assert.match(auth, /localStorage\.getItem\('customer_token'\)/);
  assert.match(auth, /if \(signedInOnOpen\) \{\s*return <Navigate to=\{resolveRedirect\(location\.state\?\.from, '\/'\)\} replace \/>;/);
  // The early return sits after every hook (hooks must run in the same order each render).
  assert.ok(auth.indexOf('if (signedInOnOpen)') > auth.lastIndexOf('useEffect('));
});

test('app screen snaps back to 100% if an Android WebView ends up zoomed (home page cut off at ~2.5x)', () => {
  const ctx = read('frontend/src/utils/appContext.js');
  const lock = ctx.slice(ctx.indexOf('export const lockAppZoom'));
  assert.match(lock, /visualViewport/);
  assert.match(lock, /vv\.scale/);
  assert.match(lock, /addEventListener\('resize', resetZoom\)/);
  const html = read('frontend/index.html');
  assert.match(html, /maximum-scale=1\.0, minimum-scale=1\.0, user-scalable=no/);
  assert.match(html, /touchAction = 'pan-x pan-y'/);
});

test('no zoom on the website either (owner, 10 Dec 2026): locked viewport tag in the HTML, lock not limited to the app', () => {
  const html = read('frontend/index.html');
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1\.0, maximum-scale=1\.0, minimum-scale=1\.0, user-scalable=no, viewport-fit=cover" \/>/);
  const ctx = read('frontend/src/utils/appContext.js');
  const lock = ctx.slice(ctx.indexOf('export const lockAppZoom'));
  assert.doesNotMatch(lock.slice(0, lock.indexOf('try {')), /isInApp\(\)/);
});

test('home refresh never flashes placeholder data: no demo products, skeleton until real data, offers wait for the server', () => {
  const shop = read('frontend/src/context/ShopContext.jsx');
  assert.match(shop, /useState\(\(\) => storedCatalog\?\.products \|\| \[\]\)/);
  assert.doesNotMatch(shop, /useState\(initialProducts\)/);
  const home = read('frontend/src/components/user/Home.jsx');
  assert.match(home, /const ready = isHomeReady\(home\) && !productsLoading && !categoriesLoading/);
  assert.match(home, /\{!ready && <HomeSkeleton/);
  const after = read('frontend/src/components/user/HomeAfterCategory.jsx');
  assert.match(after, /return stored \? tilesFromApi\(stored\) : undefined;/);
  assert.match(after, /if \(customOfferTiles === undefined\) return \[\];/);
  for (const f of ['useCategoryTree.js', 'useHomeSections.js']) {
    assert.match(read(`frontend/src/utils/${f}`), /readStored\(/, f);
  }
});

test('app bottom navbar clears the Android gesture bar', () => {
  const html = read('frontend/index.html');
  assert.match(html, /\.jp-app, \.jp-edge \{ --jp-bottom-safe: max\(22px, env\(safe-area-inset-bottom\)\); \}/);
  const nav = read('frontend/src/components/user/BottomNavigation.jsx');
  assert.match(nav, /var\(--jp-bottom-safe/);
});
