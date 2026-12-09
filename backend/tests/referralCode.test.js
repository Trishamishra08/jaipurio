// Referral code typed at checkout (for buyers who installed the app and never opened the
// affiliate link), and the rule that an affiliate earns nothing on their own orders.
// Run: npm test   (the Affiliate model is stubbed: no database)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const resolve = (p) => require.resolve(path.join(__dirname, '..', p));
const stub = (file, exports) => {
  require.cache[resolve(file)] = { id: resolve(file), filename: resolve(file), loaded: true, exports };
};

const affiliates = [
  { _id: 'a1', user: 'owner1', status: 'Approved', referralCode: 'ed6ad390ae', previousCodes: ['oldcode'] },
  { _id: 'a2', user: 'owner2', status: 'Pending', referralCode: 'notyet', previousCodes: [] },
];
const matches = (val, cond) => (cond && cond.$regex ? cond.$regex.test(val) : val === cond);
stub('models/affiliateModel.js', {
  findOne: async (q) =>
    affiliates.find((a) => a.status === q.status && (
      ('referralCode' in q && matches(a.referralCode, q.referralCode)) ||
      ('previousCodes' in q && a.previousCodes.some((c) => matches(c, q.previousCodes)))
    )) || null,
});
stub('models/affiliateEarningModel.js', {});
stub('models/affiliatePayoutModel.js', {});
stub('models/orderModel.js', {});
stub('services/notify.js', { notify: () => {} });

const { findApprovedAffiliateByCode, isOwnAffiliate } = require('../services/affiliateCode');
const { checkReferralCode } = require('../controllers/affiliateController');

const run = async (code, userId) => {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
  await checkReferralCode({ query: { code }, user: { _id: userId } }, res);
  return res;
};

test('lookup: approved code, any letter case, and an old code still count; others do not', async () => {
  assert.equal((await findApprovedAffiliateByCode('ed6ad390ae'))?._id, 'a1');
  assert.equal((await findApprovedAffiliateByCode(' ED6AD390AE '))?._id, 'a1');
  assert.equal((await findApprovedAffiliateByCode('oldcode'))?._id, 'a1');
  assert.equal(await findApprovedAffiliateByCode('notyet'), null); // not approved
  assert.equal(await findApprovedAffiliateByCode('nope'), null);
  assert.equal(await findApprovedAffiliateByCode('(['), null); // regex characters are escaped
  assert.equal(await findApprovedAffiliateByCode(''), null);
});

test('own code: never counts for the affiliate themself', () => {
  assert.equal(isOwnAffiliate(affiliates[0], 'owner1'), true);
  assert.equal(isOwnAffiliate(affiliates[0], 'someoneElse'), false);
  assert.equal(isOwnAffiliate(null, 'owner1'), false);
});

test('checkout check: valid, not found, own code; never reveals who the affiliate is', async () => {
  const ok = await run('ed6ad390ae', 'buyer9');
  assert.deepEqual(ok.body.data, { valid: true, code: 'ed6ad390ae' });

  const missing = await run('nope', 'buyer9');
  assert.equal(missing.body.data.valid, false);
  assert.match(missing.body.data.message, /not found/);

  const own = await run('ed6ad390ae', 'owner1');
  assert.equal(own.body.data.valid, false);
  assert.match(own.body.data.message, /your own referral code/);

  for (const r of [ok, missing, own]) assert.doesNotMatch(JSON.stringify(r.body), /owner1|a1|Approved/);

  assert.equal((await run('', 'buyer9')).statusCode, 400);
});

test('orders use the same lookup and drop the buyer\'s own code; the check route needs login', () => {
  const root = path.join(__dirname, '..', '..');
  const order = fs.readFileSync(path.join(root, 'backend/controllers/orderController.js'), 'utf8');
  assert.match(order, /let affiliate = referralCode \? await findApprovedAffiliateByCode\(referralCode\) : null;\s*if \(isOwnAffiliate\(affiliate, userId\)\) affiliate = null;/);
  const routes = fs.readFileSync(path.join(root, 'backend/routes/affiliateRoutes.js'), 'utf8');
  assert.match(routes, /router\.get\('\/check-code', protect, checkReferralCode\);/);
  const checkout = fs.readFileSync(path.join(root, 'frontend/src/components/user/Checkout.jsx'), 'utf8');
  assert.match(checkout, /api\.get\('\/affiliates\/check-code', \{ params: \{ code \} \}\)/);
  assert.match(checkout, /const referralCode = getActiveReferralCode\(\) \|\| '';/);
});
