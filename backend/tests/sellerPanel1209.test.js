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

test('app splash fades in at full size (no zoom when the app opens); pinch zoom stays off in the app', () => {
  const splash = read('frontend/src/components/shared/SplashPage.jsx');
  const video = splash.slice(splash.indexOf('<video'), splash.indexOf('/>', splash.indexOf('<video')));
  assert.doesNotMatch(video, /scale-10\d|transition-\[opacity,transform\]/);
  assert.match(video, /transition-opacity/);
  const html = read('frontend/index.html');
  assert.match(html, /maximum-scale=1\.0, minimum-scale=1\.0, user-scalable=no/);
});

test('login screen photos fade without zooming (the app opens on login when signed out)', () => {
  const frame = read('frontend/src/components/user/AuthFrame.jsx');
  const img = frame.slice(frame.indexOf('<motion.img'), frame.indexOf('/>', frame.indexOf('<motion.img')));
  assert.doesNotMatch(img, /scale/);
  assert.match(img, /initial=\{\{ opacity: 0 \}\}/);
});
