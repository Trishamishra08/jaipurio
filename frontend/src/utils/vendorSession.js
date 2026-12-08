// Seller login kept on the device, so closing the app (or removing it from recent apps)
// does not sign the seller out. A login counts while its token has not expired (30 days).
//
// Saved in localStorage, plus a backup cookie: some Android WebViews lose localStorage when
// the app is killed, while cookies are kept. The cookie is limited to /vendor pages, so it
// is never sent to the API, and it expires with the token.

const COOKIE = 'jp_vendor_session';
const COOKIE_PATH = '/vendor';

const tokenExpiry = (token) => {
  try {
    const payload = JSON.parse(atob(String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
};

const writeCookie = (value, maxAgeSeconds) => {
  try {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${COOKIE}=${encodeURIComponent(value)}; Max-Age=${maxAgeSeconds}; Path=${COOKIE_PATH}; SameSite=Strict${secure}`;
  } catch {
    /* cookies blocked: localStorage alone */
  }
};

const readCookie = () => {
  try {
    const hit = document.cookie.split('; ').find((c) => c.startsWith(`${COOKIE}=`));
    return hit ? decodeURIComponent(hit.slice(COOKIE.length + 1)) : '';
  } catch {
    return '';
  }
};

/** Save the seller login after sign-in or sign-up. */
export const saveVendorSession = (token) => {
  localStorage.setItem('vendor_token', token);
  localStorage.setItem('vendor_auth', 'true');
  const exp = tokenExpiry(token);
  const maxAge = exp ? Math.max(0, Math.floor((exp - Date.now()) / 1000)) : 30 * 86400;
  writeCookie(token, maxAge);
  // Ask the browser not to evict this site's storage (honoured by Chrome / installed apps).
  try {
    navigator.storage?.persist?.();
  } catch {
    /* not supported */
  }
};

export const clearVendorSession = () => {
  localStorage.removeItem('vendor_auth');
  localStorage.removeItem('vendor_token');
  writeCookie('', 0);
};

/** True when this device holds a seller login that is still valid. */
export const hasVendorSession = () => {
  let token = localStorage.getItem('vendor_auth') === 'true' ? localStorage.getItem('vendor_token') : '';
  if (!token) {
    // localStorage was wiped (app killed): restore from the backup cookie.
    const saved = readCookie();
    if (!saved) return false;
    localStorage.setItem('vendor_token', saved);
    localStorage.setItem('vendor_auth', 'true');
    token = saved;
  }
  if (token === 'demo-vendor-token') return true; // local demo login
  const exp = tokenExpiry(token);
  if (exp && exp <= Date.now()) {
    clearVendorSession(); // expired: sign in again
    return false;
  }
  return true;
};
