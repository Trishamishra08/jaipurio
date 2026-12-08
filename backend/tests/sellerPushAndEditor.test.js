// Seller "Turn on notifications" never spins forever (every step has a time limit and a
// clear message), and the seller editor has every tool except UI Blocks.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = (p) => fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'src', p), 'utf8');

test('push: permission, worker, token and save are all time-limited', () => {
  const push = src('services/pushNotificationService.js');
  assert.match(push, /withTimeout\(Promise\.resolve\(answer\), PERMISSION_WAIT_MS, 'permission'\)/);
  assert.match(push, /withTimeout\(navigator\.serviceWorker\.ready, STEP_WAIT_MS, 'worker'\)/);
  assert.match(push, /withTimeout\(getToken\(messaging, \{ vapidKey, serviceWorkerRegistration \}\), STEP_WAIT_MS, 'token'\)/);
  assert.equal((push.match(/SAVE_WAIT_MS \+ 1000,\s*'save'/g) || []).length, 2);
  assert.equal((push.match(/message: failureMessage\(error\)/g) || []).length, 2);
});

test('push banner explains where the Allow prompt is while waiting', () => {
  const card = src('components/shared/PushPermissionPrompt.jsx');
  assert.match(card, /setTimeout\(\(\) => setSlow\(true\), 6000\)/);
  assert.match(card, /busy && slow &&/);
});

test('seller editor: no UI Blocks, all other toolbar tools kept', () => {
  const ed = src('components/admin/ecommerce/AdminCkEditor.jsx');
  assert.match(ed, /const SELLER_TOOLBAR_ITEMS = TOOLBAR_ITEMS\.filter\(\(item\) => item !== 'uiBlocks'\);/);
  assert.match(ed, /items: seller \? SELLER_TOOLBAR_ITEMS : TOOLBAR_ITEMS,/);
  assert.match(ed, /open=\{uiBlocksOpen && !seller\}/);
  assert.match(ed, /\{showUiBlocksHint && !seller \? \(/);
});

test('seller shipping fields accept numbers only; uploads show the server reason', () => {
  const page = src('components/vendor/VendorProductEdit.jsx');
  for (const [v, set] of [['weight', 'setWeight'], ['length', 'setLength'], ['width', 'setWidth'], ['height', 'setHeight']]) {
    const flat = page.replace(/\s+/g, ' ');
    assert.ok(
      flat.includes(`inputMode="decimal" placeholder="0" value={${v}} onChange={(e) => ${set}(numbersOnly(e.target.value))}`),
      v
    );
  }
  assert.match(page, /await api\.post\('\/upload', formData/);
  assert.match(page, /Image upload failed: \$\{err\?\.parsedMessage/);
  assert.match(src('components/admin/ecommerce/AdminCkEditor.jsx'), /Upload failed: \$\{err\?\.parsedMessage/);
});

test('numbersOnly keeps digits and the first decimal point', () => {
  const page = src('components/vendor/VendorProductEdit.jsx');
  const body = page.slice(page.indexOf('const numbersOnly = (value) => {'), page.indexOf('};', page.indexOf('const numbersOnly = (value) => {')) + 2);
  // eslint-disable-next-line no-new-func
  const numbersOnly = new Function(`${body}; return numbersOnly;`)();
  assert.equal(numbersOnly('1,700g'), '1700');
  assert.equal(numbersOnly('60.96.5cm'), '60.965');
  assert.equal(numbersOnly('abc'), '');
  assert.equal(numbersOnly('-76.2'), '76.2');
  assert.equal(numbersOnly(0), '0');
});

test('seller add product: Status + Publish last on phones, FAQ Add stays in its card', () => {
  const page = src('components/vendor/VendorProductEdit.jsx');
  assert.match(page, /<div className="lg:col-span-4 flex flex-col gap-4">/);
  assert.match(page, /\{\/\* Card: Publish Actions[^*]*\*\/\}\s*<div className="order-12 lg:order-none /);
  assert.match(page, /\{\/\* Card: Status[^*]*\*\/\}\s*<div className="order-11 lg:order-none /);
  assert.match(page, /className="flex-1 min-w-0 w-full truncate border/);
});
