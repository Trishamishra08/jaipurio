const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getMessaging } = require('firebase-admin/messaging');

/*
 * Firebase Admin (server side of push notifications).
 *
 * Credentials, in order of preference:
 *   FIREBASE_SERVICE_ACCOUNT  — the service-account JSON, raw or base64-encoded
 *   FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY (+ optional ids)
 * With neither set, push is disabled: every send is a no-op and the in-app
 * notification inbox keeps working.
 */

const FCM_BATCH = 500; // sendEachForMulticast limit

const parseServiceAccount = () => {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || '').trim();
  if (raw) {
    try {
      const json = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
      const sa = JSON.parse(json);
      if (sa.private_key) sa.private_key = sa.private_key.replace(/\\n/g, '\n');
      return sa;
    } catch (err) {
      console.error('FCM: FIREBASE_SERVICE_ACCOUNT is not valid JSON/base64 JSON:', err.message);
      return null;
    }
  }
  if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
    return {
      type: 'service_account',
      project_id: process.env.FIREBASE_PROJECT_ID,
      private_key_id: process.env.FIREBASE_PRIVATE_KEY_ID,
      private_key: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      client_email: process.env.FIREBASE_CLIENT_EMAIL,
      client_id: process.env.FIREBASE_CLIENT_ID,
      token_uri: 'https://oauth2.googleapis.com/token',
    };
  }
  return null;
};

/** Firebase project of the server key (not secret): shows which key a server really runs with. */
const serverProjectId = () => parseServiceAccount()?.project_id || null;

let firebaseApp = null;
let initTried = false; // log the "not configured" / failure message only once
const init = () => {
  if (firebaseApp) return firebaseApp;
  if (process.env.PUSH_ENABLED === 'false' || initTried) return null;
  initTried = true;
  if (getApps().length) {
    firebaseApp = getApps()[0];
    return firebaseApp;
  }
  const sa = parseServiceAccount();
  if (!sa) {
    console.info('FCM: Firebase credentials not set — push notifications disabled (in-app inbox still works).');
    return null;
  }
  try {
    firebaseApp = initializeApp({ credential: cert(sa) });
    console.log('FCM: Firebase Admin initialized.');
  } catch (err) {
    console.error('FCM: Firebase Admin initialization failed:', err.message);
    firebaseApp = null;
  }
  return firebaseApp;
};
init();

const isPushEnabled = () => Boolean(init());

/**
 * Firebase app for checking sign-ins (phone OTP, services/firebasePhoneAuth.js). Same
 * credentials as push, but it works with PUSH_ENABLED=false too: a separate named app,
 * so turning push off never turns sign-in off (and the other way round).
 */
let authApp = null;
let authInitTried = false;
const getFirebaseApp = () => {
  const pushApp = init();
  if (pushApp) return pushApp;
  if (authApp || authInitTried) return authApp;
  authInitTried = true;
  const sa = parseServiceAccount();
  if (!sa) return null;
  try {
    authApp = initializeApp({ credential: cert(sa) }, 'jaipurio-auth');
  } catch (err) {
    console.error('Firebase Admin (sign-in) initialization failed:', err.message);
    authApp = null;
  }
  return authApp;
};

const siteUrl = () => (process.env.SITE_URL || 'https://jaipurio.in').replace(/\/+$/, '');
const absolute = (link) => (!link ? siteUrl() : /^https?:\/\//i.test(link) ? link : `${siteUrl()}${link.startsWith('/') ? '' : '/'}${link}`);
const stringData = (data = {}) =>
  Object.fromEntries(
    Object.entries(data)
      .filter(([, v]) => v !== undefined && v !== null)
      .map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])
  );

const ANDROID_CHANNEL = {
  order: 'orders', payment: 'orders', return: 'orders', stock: 'orders', product: 'orders',
  payout: 'payouts', affiliate: 'payouts',
  chat: 'chat', support: 'chat',
  promotion: 'promotions',
};

/**
 * Builds the platform-specific parts of an FCM message.
 * @param {{ title, body, link, image, category, tag, data }} p
 */
const buildMessage = (p) => {
  const link = p.link || '/';
  const data = stringData({ ...(p.data || {}), link, category: p.category || 'general' });
  const transactional = p.category !== 'promotion';
  return {
    notification: { title: p.title, body: p.body, ...(p.image ? { imageUrl: absolute(p.image) } : {}) },
    data,
    webpush: {
      notification: {
        icon: '/favicon-192.png',
        badge: '/notification-badge.png',
        ...(p.tag ? { tag: p.tag, renotify: true } : {}),
      },
      fcmOptions: { link: absolute(link) },
    },
    android: {
      priority: transactional ? 'high' : 'normal',
      notification: {
        channelId: ANDROID_CHANNEL[p.category] || 'general',
        ...(p.tag ? { tag: p.tag } : {}),
        clickAction: 'OPEN_LINK',
      },
    },
    apns: { payload: { aps: { sound: 'default' } } },
  };
};

// Errors meaning the token will never work again — delete it.
const DEAD_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);
/**
 * Errors of a token tied to an old key: made under another Firebase project
 * (mismatched-credential), or a browser subscription made with an old Web Push key, which
 * the browser's push service refuses with 403 "third party webpush service".
 */
const isOldKeyError = (code, message = '') =>
  code === 'messaging/mismatched-credential' ||
  code === 'messaging/third-party-auth-error' ||
  /third party webpush service/i.test(message);

/**
 * Which failed tokens to delete. failures: [{ token, code, message }].
 * Old-key tokens (above) fail forever. The same errors also come from a wrong key of our
 * own, which must never wipe every device, so such tokens go only when another token in
 * the same send went through (successCount > 0), which proves our own keys are right.
 */
const deadTokensOf = (failures, successCount) =>
  failures
    .filter(({ code, message }) => DEAD_TOKEN_CODES.has(code) || (isOldKeyError(code, message) && successCount > 0))
    .map(({ token }) => token);

/**
 * Sends one message to many tokens.
 * @returns {{ successCount, failureCount, deadTokens: string[], errors: Object<string, number> }}
 */
async function sendToTokens(tokens, payload) {
  const list = [...new Set((tokens || []).filter(Boolean))];
  const result = { successCount: 0, failureCount: 0, deadTokens: [], skipped: false };
  if (!list.length) return result;
  const app = init();
  if (!app) return { ...result, skipped: true };

  const messaging = getMessaging(app);
  const base = buildMessage(payload);
  const failures = [];
  for (let i = 0; i < list.length; i += FCM_BATCH) {
    const chunk = list.slice(i, i + FCM_BATCH);
    try {
      const res = await messaging.sendEachForMulticast({ ...base, tokens: chunk });
      result.successCount += res.successCount;
      result.failureCount += res.failureCount;
      res.responses.forEach((r, idx) => {
        if (!r.success) failures.push({ token: chunk[idx], code: r.error?.code, message: r.error?.message });
      });
    } catch (err) {
      result.failureCount += chunk.length;
      chunk.forEach((token) => failures.push({ token, code: err.code || 'send-failed' }));
      console.error('FCM: multicast failed:', err.code || '', err.message);
    }
  }
  result.deadTokens = deadTokensOf(failures, result.successCount);
  // Why sends failed, by Google's error code (no tokens): tells a wrong or old server key
  // (e.g. mismatched-credential, app/invalid-credential) apart from devices that are gone.
  result.errors = failures.reduce((acc, { code }) => ({ ...acc, [code || 'unknown']: (acc[code || 'unknown'] || 0) + 1 }), {});
  if (failures.length && !result.successCount) {
    console.error('FCM: no device reached. Errors:', JSON.stringify(result.errors));
  }
  return result;
}

async function sendToTopic(topic, payload) {
  const app = init();
  if (!app) return { skipped: true };
  try {
    const id = await getMessaging(app).send({ ...buildMessage(payload), topic });
    return { messageId: id };
  } catch (err) {
    console.error(`FCM: topic send to "${topic}" failed:`, err.message);
    return { error: err.message };
  }
}

async function subscribeToTopic(tokens, topic) {
  const app = init();
  const list = (tokens || []).filter(Boolean);
  if (!app || !list.length) return null;
  try {
    return await getMessaging(app).subscribeToTopic(list, topic);
  } catch (err) {
    console.error(`FCM: subscribe to "${topic}" failed:`, err.message);
    return null;
  }
}

async function unsubscribeFromTopic(tokens, topic) {
  const app = init();
  const list = (tokens || []).filter(Boolean);
  if (!app || !list.length) return null;
  try {
    return await getMessaging(app).unsubscribeFromTopic(list, topic);
  } catch (err) {
    console.error(`FCM: unsubscribe from "${topic}" failed:`, err.message);
    return null;
  }
}

/** Legacy signature kept for old callers: sendPushNotification(tokens, { title, body, data }). */
async function sendPushNotification(tokens, payload) {
  return sendToTokens(tokens, { title: payload.title, body: payload.body, data: payload.data, link: payload.data?.link });
}

module.exports = {
  isPushEnabled,
  serverProjectId,
  getFirebaseApp,
  buildMessage,
  sendToTokens,
  deadTokensOf,
  sendToTopic,
  subscribeToTopic,
  unsubscribeFromTopic,
  sendPushNotification,
};
