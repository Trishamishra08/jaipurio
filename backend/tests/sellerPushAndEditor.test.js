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
