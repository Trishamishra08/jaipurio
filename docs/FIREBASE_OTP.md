# Firebase phone OTP: setup checklist

Customer login and sign-up can send the OTP through **Firebase Phone Auth** instead of our own SMS (SMS India Hub). The code is in place and **switched off** until the steps below are done. While it is off, nothing changes for customers.

## How it works

1. The customer enters their number and taps **Send OTP**. The browser asks Firebase to send the SMS. An invisible Google reCAPTCHA runs first, which stops bots from triggering SMS in bulk.
2. The customer types the 6-digit code. The browser confirms it with Firebase and gets a signed proof (an ID token).
3. The browser sends that proof to our server (`POST /api/users/firebase-login`). The server checks Google's signature, our Firebase project, that it was a phone sign-in less than 15 minutes old, and that the number is +91. Only then does it sign the customer in with our usual login.
4. A new number goes on to the sign-up form as before. The form sends the same proof to `/api/users/register`, and the server checks that the number in the proof matches the form.

The browser is never trusted on its own: no proof, no login.

| Part | File |
|---|---|
| Browser: send / confirm OTP | `frontend/src/services/phoneOtp.js` (used by `Auth.jsx`, `Register.jsx`) |
| Server: check the proof | `backend/services/firebasePhoneAuth.js` |
| Server: login and sign-up | `firebaseLogin`, `register` in `backend/controllers/userController.js` |
| Tests | `backend/tests/firebasePhoneOtp.test.js` |

## Before switching it on

### 0. Owner's yes (cost)
Firebase sends these SMS on the **Blaze (pay-as-you-go)** plan, and Google charges for each SMS. Check the current price for India on the Firebase pricing page. AGENTS.md requires the owner's yes before any paid service is used.

### 1. Firebase console (the same project already used for push notifications)
- **Authentication → Sign-in method → Phone → Enable.**
- **Authentication → Settings → Authorized domains:** add `jaipurio.in`, `www.jaipurio.in`, the staging domain, and `localhost`. reCAPTCHA refuses any domain that isn't listed.
- **Authentication → Settings → SMS region policy:** allow **India only**. This blocks costly SMS fraud to other countries.
- **Authentication → Sign-in method → Phone → Phone numbers for testing:** add the team test numbers (the same ones as `OTP_TEST_NUMBERS`) with code `989898`. Firebase sends no SMS and charges nothing for these. Never add a customer's number.

### 2. Google Cloud console (same project) → APIs & Services → Credentials → the browser API key
- If the key is limited to certain websites, the list must include `jaipurio.in/*`, `www.jaipurio.in/*` and the staging domain.
- If the key is limited to certain APIs, **Identity Toolkit API** must be on the list.

### 3. Server environment (Coolify, API service)
- `FIREBASE_SERVICE_ACCOUNT` is already set for push. It must be from the **same Firebase project** as the web config. Nothing new is needed if push already works.

### 4. Frontend build variables (Coolify, web service)
- The `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID` and `VITE_FIREBASE_APP_ID` values are already set for push.
- Add **`VITE_OTP_PROVIDER=firebase`**, then **redeploy** the web service. It is a build-time value, so it only takes effect after a new build.
- These values are public, which is normal: a Firebase web config is not a secret. Our server holds the secret part.

### 5. Android app
The app shows the website, so it uses the same flow. The app's WebView must allow JavaScript and DOM storage (it already does for login today). If reCAPTCHA shows a picture challenge inside the app, that is Google's bot check and is expected now and then.

## Test on staging first
1. Deploy staging with `VITE_OTP_PROVIDER=firebase`.
2. Log in with a team test number and `989898`. This sends no SMS.
3. Log in with a real team phone. The SMS comes from Google.
4. Try a new number to check the sign-up path, and a wrong code to check the error message.
5. Only then set it on production. That is the owner's call.

## Switching back
Clear `VITE_OTP_PROVIDER` and redeploy the web service. Customers then get our own SMS (SMS India Hub) again. Both server routes stay in place, so nothing else changes.
