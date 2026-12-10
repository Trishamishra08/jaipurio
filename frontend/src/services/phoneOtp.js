import api from '../utils/api';
import { firebaseApp, isFirebaseConfigured } from '../firebase';

/*
 * Customer phone OTP for login and sign-up, from one place.
 *
 *   VITE_OTP_PROVIDER=firebase  → Firebase Phone Auth texts the OTP (Google's SMS). The code
 *                                 is confirmed with Firebase, and our server only accepts
 *                                 Firebase's signed proof (POST /users/firebase-login).
 *   anything else (default)     → our own server sends the OTP (SMS India Hub), as before.
 *
 * VITE_OTP_PROVIDER is public (it is in the browser bundle): it is a switch, not a secret.
 * Firebase is used only when the Firebase web config is set too, so a missing config can
 * never leave customers without a way to log in.
 */
export const usesFirebaseOtp = () =>
  import.meta.env.VITE_OTP_PROVIDER === 'firebase' && isFirebaseConfigured && Boolean(firebaseApp);

let confirmation = null; // Firebase's handle for the OTP just sent
let confirmedFor = '';
let verifier = null;
let authMod = null;

const loadAuth = async () => {
  // firebase/auth is loaded only when someone actually asks for an OTP.
  if (!authMod) authMod = await import('firebase/auth');
  return authMod;
};

/** Invisible reCAPTCHA that Firebase needs before it sends an SMS (stops SMS bombing). */
const getVerifier = async () => {
  const { getAuth, RecaptchaVerifier } = await loadAuth();
  if (verifier) return verifier;
  let box = document.getElementById('jp-otp-recaptcha');
  if (!box) {
    box = document.createElement('div');
    box.id = 'jp-otp-recaptcha';
    document.body.appendChild(box);
  }
  verifier = new RecaptchaVerifier(getAuth(firebaseApp), box, { size: 'invisible' });
  return verifier;
};

const resetVerifier = () => {
  try {
    verifier?.clear();
  } catch {
    /* already gone */
  }
  verifier = null;
  document.getElementById('jp-otp-recaptcha')?.remove();
};

const FIREBASE_ERRORS = {
  'auth/invalid-phone-number': 'Enter a valid 10-digit mobile number',
  'auth/too-many-requests': 'Too many OTP requests. Please try again after some time.',
  'auth/quota-exceeded': 'OTP service is busy right now. Please try again later.',
  'auth/invalid-verification-code': 'Incorrect OTP. Please check and try again.',
  'auth/code-expired': 'This OTP has expired. Please request a new one.',
  'auth/missing-verification-code': 'Enter the 6-digit OTP',
  'auth/captcha-check-failed': 'Verification failed. Please try again.',
  'auth/network-request-failed': 'No internet connection. Please try again.',
  'jp/no-otp': 'Please tap "Send OTP" first.',
};

/** Friendly message for a failed OTP step (Firebase or our server). */
export const otpErrorMessage = (err, fallback = 'Could not send OTP. Please try again.') =>
  FIREBASE_ERRORS[err?.code] || err?.response?.data?.message || fallback;

/**
 * Sends the OTP. purpose: 'login' | 'register' (only matters for our own SMS route).
 * Resolves { message } for the toast; throws on failure (use otpErrorMessage).
 */
export const sendPhoneOtp = async (mobile, purpose = 'login') => {
  if (!usesFirebaseOtp()) {
    const res = await api.post(purpose === 'register' ? '/users/send-register-otp' : '/users/send-otp', { mobile });
    return {
      message: res.data.staticOtp ? res.data.message : 'OTP sent successfully to your mobile number.',
    };
  }
  const { getAuth, signInWithPhoneNumber } = await loadAuth();
  try {
    confirmation = await signInWithPhoneNumber(getAuth(firebaseApp), `+91${mobile}`, await getVerifier());
    confirmedFor = mobile;
    return { message: 'OTP sent successfully to your mobile number.' };
  } catch (err) {
    resetVerifier(); // a used or failed reCAPTCHA cannot be reused for "Resend"
    throw err;
  }
};

/**
 * Confirms the OTP with Firebase and returns its signed proof (an ID token) for our server.
 * Only for Firebase mode.
 */
export const confirmFirebaseOtp = async (mobile, otp) => {
  if (!confirmation || confirmedFor !== mobile) {
    throw Object.assign(new Error('Please request an OTP first.'), { code: 'jp/no-otp' });
  }
  const cred = await confirmation.confirm(otp);
  const token = await cred.user.getIdToken();
  // Our own login (JWT) is what the site uses; the Firebase session is not needed after this.
  loadAuth().then(({ getAuth, signOut }) => signOut(getAuth(firebaseApp))).catch(() => {});
  return token;
};

/**
 * Login step 2. Firebase mode: confirm with Firebase, then our server signs the customer in.
 * Server mode: our server checks the OTP itself. Same answer shape either way
 * ({ success, needsRegistration } or { success, data: { token, ... } }), plus the proof
 * to hand to the sign-up form when the number has no account yet.
 */
export const verifyPhoneOtp = async (mobile, otp) => {
  if (!usesFirebaseOtp()) {
    const res = await api.post('/users/verify-otp', { mobile, otp });
    return { ...res.data, firebaseToken: null };
  }
  const firebaseToken = await confirmFirebaseOtp(mobile, otp);
  const res = await api.post('/users/firebase-login', { idToken: firebaseToken });
  return { ...res.data, firebaseToken };
};
