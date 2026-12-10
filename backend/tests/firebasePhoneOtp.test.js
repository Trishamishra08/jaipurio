const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { verifyFirebasePhoneToken, MAX_SIGN_IN_AGE_SEC } = require('../services/firebasePhoneAuth');
const { classify } = require('../middlewares/rateLimiter');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', '..', rel), 'utf8');
const now = () => Math.floor(Date.now() / 1000);
const fake = (claims) => ({ verifyIdToken: async () => claims });
const phoneClaims = (extra = {}) => ({
  uid: 'u1',
  phone_number: '+919876543210',
  auth_time: now() - 30,
  firebase: { sign_in_provider: 'phone' },
  ...extra,
});

test('firebase OTP: a fresh, Google-verified phone sign-in gives the 10-digit number', async () => {
  const r = await verifyFirebasePhoneToken('tok', fake(phoneClaims()));
  assert.equal(r.mobile, '9876543210');
});

test('firebase OTP: refused when Google rejects the token, it is not a phone sign-in, too old, or not +91', async () => {
  const cases = [
    { verifyIdToken: async () => { throw new Error('bad signature'); } },
    fake(phoneClaims({ firebase: { sign_in_provider: 'password' } })),
    fake(phoneClaims({ phone_number: undefined })),
    fake(phoneClaims({ auth_time: now() - MAX_SIGN_IN_AGE_SEC - 5 })),
    fake(phoneClaims({ phone_number: '+14155550100' })),
  ];
  for (const deps of cases) {
    await assert.rejects(verifyFirebasePhoneToken('tok', deps), (err) => err.status === 401);
  }
  await assert.rejects(verifyFirebasePhoneToken('', fake(phoneClaims())), (err) => err.status === 400);
});

test('firebase OTP: route exists, is rate limited as auth, and register checks the number in the proof', () => {
  assert.equal(classify({ method: 'POST', path: '/api/users/firebase-login', originalUrl: '/api/users/firebase-login', body: {} }), 'auth');
  const routes = read('backend/routes/userRoutes.js');
  assert.match(routes, /router\.post\('\/firebase-login', firebaseLogin\)/);
  const ctrl = read('backend/controllers/userController.js');
  assert.match(ctrl, /verified\.mobile !== String\(mobile\)/);
});

test('firebase OTP in the browser: switched by VITE_OTP_PROVIDER, server SMS stays the default', () => {
  const otp = read('frontend/src/services/phoneOtp.js');
  assert.match(otp, /import\.meta\.env\.VITE_OTP_PROVIDER === 'firebase' && isFirebaseConfigured/);
  assert.match(otp, /'\/users\/firebase-login'/);
  assert.match(read('frontend/src/components/user/Auth.jsx'), /verifyPhoneOtp\(form\.mobile, form\.otp\)/);
  assert.match(read('frontend/src/components/user/Register.jsx'), /sendPhoneOtp\(form\.mobile, 'register'\)/);
});

test('home draws from the last visit at once (catalogue, banners, mixed pool, sections, offers)', () => {
  const shop = read('frontend/src/context/ShopContext.jsx');
  assert.match(shop, /readStored\('catalog'\)/);
  assert.match(shop, /writeStored\('catalog'/);
  assert.match(shop, /readStored\('banners'\)/);
  assert.match(read('frontend/src/utils/useMixedProducts.js'), /readStored\('mixed'\)/);
  assert.match(read('frontend/src/utils/useSectionProducts.js'), /readStored\(`section:\$\{key\}`\)/);
  assert.match(read('frontend/src/components/user/HomeAfterCategory.jsx'), /readStored\(`offers:\$\{offersKey\}`\)/);
});

test('bottom navbar clears the gesture bar on any edge-to-edge phone page, not only a recognised app', () => {
  const html = read('frontend/index.html');
  assert.match(html, /\.jp-app, \.jp-edge \{ --jp-bottom-safe: max\(22px/);
  assert.match(html, /classList\.toggle\('jp-edge'/);
});
