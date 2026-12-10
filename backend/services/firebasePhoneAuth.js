const { getAuth } = require('firebase-admin/auth');
const { getFirebaseApp } = require('./firebaseAdmin');

/*
 * Firebase phone OTP, server side.
 *
 * The browser asks Firebase to text the OTP (firebase/auth signInWithPhoneNumber) and
 * confirms the code with Firebase. Firebase then gives it an ID token: a short-lived,
 * Google-signed proof that this phone number was just verified. The browser sends that
 * token here; it is never trusted on its own word. We check Google's signature, that it
 * is for our Firebase project, that it was a phone sign-in, that it is fresh, and only
 * then read the number from it.
 *
 * Needs the Firebase service account already used for push (FIREBASE_SERVICE_ACCOUNT,
 * or FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY).
 */

// A sign-in older than this is not accepted for a new login (the ID token itself lives 1 h).
const MAX_SIGN_IN_AGE_SEC = 15 * 60;

const httpError = (status, message) => Object.assign(new Error(message), { status });

const isFirebaseOtpReady = () => Boolean(getFirebaseApp());

/**
 * Checks a Firebase ID token from the browser and returns the verified Indian mobile
 * number (10 digits). Throws an error with .status (401/503) otherwise.
 * `deps.verifyIdToken` is for tests.
 */
const verifyFirebasePhoneToken = async (idToken, deps = {}) => {
  if (!idToken || typeof idToken !== 'string' || idToken.length > 4096) {
    throw httpError(400, 'Missing phone verification. Please request a new OTP.');
  }
  let verify = deps.verifyIdToken;
  if (!verify) {
    const app = getFirebaseApp();
    if (!app) throw httpError(503, 'Phone OTP sign-in is not configured on the server.');
    const auth = getAuth(app);
    // checkRevoked: a token from a disabled/revoked Firebase user is refused.
    verify = (token) => auth.verifyIdToken(token, true);
  }

  let decoded;
  try {
    decoded = await verify(idToken);
  } catch {
    throw httpError(401, 'Phone verification expired or invalid. Please request a new OTP.');
  }

  if (decoded?.firebase?.sign_in_provider !== 'phone' || !decoded.phone_number) {
    throw httpError(401, 'This sign-in was not a phone OTP.');
  }
  const now = Math.floor(Date.now() / 1000);
  if (!decoded.auth_time || now - decoded.auth_time > MAX_SIGN_IN_AGE_SEC) {
    throw httpError(401, 'Phone verification expired. Please request a new OTP.');
  }
  const m = /^\+91([6-9]\d{9})$/.exec(String(decoded.phone_number));
  if (!m) throw httpError(401, 'Only Indian mobile numbers (+91) can sign in.');
  return { mobile: m[1], uid: decoded.uid };
};

module.exports = { verifyFirebasePhoneToken, isFirebaseOtpReady, MAX_SIGN_IN_AGE_SEC };
