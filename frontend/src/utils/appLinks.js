import { isInApp } from './appContext';

/**
 * Play Store pages of the two apps. Until the exact listings are set (VITE_USER_APP_URL /
 * VITE_SELLER_APP_URL at build time: public links, nothing secret), a Play Store search that
 * always finds the published app is used.
 */
export const USER_APP_URL =
  import.meta.env.VITE_USER_APP_URL || 'https://play.google.com/store/search?q=jaipurio&c=apps';
export const SELLER_APP_URL =
  import.meta.env.VITE_SELLER_APP_URL || 'https://play.google.com/store/search?q=jaipurio%20seller&c=apps';

const SELLER_PATHS = /^\/vendor(\/register|\/login)?\/?$/;

/**
 * Where a "Sell on Jaipurio" / "Become a vendor" link should go. In the customer app the seller
 * sign-up lives in the seller app, so it goes to the seller app on Play Store instead of opening
 * the seller panel inside the customer app (QA 11 Dec 2026). On the website it stays /vendor/register.
 */
export const sellerLink = (path = '/vendor/register') =>
  isInApp() && SELLER_PATHS.test(path) ? { href: SELLER_APP_URL, external: true } : { href: path, external: false };

/**
 * A referral link opened on an Android phone outside the app goes to the customer app on
 * Play Store (QA 11 Dec 2026). The code is kept for this browser too, and the affiliate page
 * tells the friend to enter the code at checkout, so the referral still counts in the app.
 * Once per visit; desktop, iPhone and the app itself stay on the website.
 */
export const sendReferralToPlayStore = (code) => {
  try {
    if (!code || typeof window === 'undefined' || isInApp()) return false;
    if (!/Android/i.test(navigator.userAgent || '')) return false;
    if (sessionStorage.getItem('jp_ref_store')) return false;
    sessionStorage.setItem('jp_ref_store', '1');
    let url = USER_APP_URL;
    // A real listing (details?id=…) passes the code to the app through Play's install referrer.
    if (/\/store\/apps\/details\?/.test(url)) url += `&referrer=${encodeURIComponent(`ref=${code}`)}`;
    window.location.href = url;
    return true;
  } catch {
    return false;
  }
};
