// Which browser origins may call the API with credentials (5 Dec 2026).
// Only our own site: production, www, staging, SITE_URL/FRONTEND_URL and, outside
// production, localhost. Requests with no Origin (Android apps, server-to-server,
// curl) are allowed; CORS only governs browsers.
const originOf = (url) => {
  try {
    return new URL(url).origin.toLowerCase();
  } catch {
    return '';
  }
};

const allowedOrigins = () => {
  const list = [
    'https://jaipurio.in',
    'https://www.jaipurio.in',
    'https://jaipurio.sakha.cloud',
    process.env.SITE_URL,
    process.env.FRONTEND_URL,
    ...String(process.env.CORS_EXTRA_ORIGINS || '').split(','),
  ]
    .map((u) => originOf(String(u || '').trim()))
    .filter(Boolean);
  return new Set(list);
};

const APP_WEBVIEW_ORIGINS = new Set(['https://localhost', 'http://localhost', 'capacitor://localhost', 'ionic://localhost']);

const isLocalhost = (origin) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);

const isAllowedOrigin = (origin) => {
  if (!origin) return true;
  const o = String(origin).toLowerCase();
  if (allowedOrigins().has(o)) return true;
  // Hybrid Android apps (Capacitor/Ionic WebView) send these fixed origins; login is a
  // Bearer token, not a cookie, so allowing them exposes nothing.
  if (APP_WEBVIEW_ORIGINS.has(o)) return true;
  if (process.env.NODE_ENV !== 'production' && isLocalhost(o)) return true;
  return false;
};

// For the `cors` package: an unknown origin gets no CORS headers (browser blocks it).
const corsOrigin = (origin, callback) => callback(null, isAllowedOrigin(origin));

module.exports = { isAllowedOrigin, corsOrigin };
