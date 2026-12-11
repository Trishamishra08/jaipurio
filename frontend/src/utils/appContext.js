const APP_FLAG = 'jp_in_app';

// Social-media in-app browsers look like WebViews but are not our app.
const SOCIAL_BROWSER = /FBAN|FBAV|Instagram|Line\/|Twitter|Snapchat|LinkedInApp/i;

/**
 * True only inside the Jaipurio native app wrapper (user agent "JaipurioApp" or
 * the ?source=app flag) — NOT for an installed web app/PWA or a generic WebView.
 * The native app registers its own push token, so the website must not.
 */
export const isNativeApp = () => {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const v = params.get('source') || params.get('app');
    if (v === 'app' || v === '1') sessionStorage.setItem(APP_FLAG, '1');
    if (sessionStorage.getItem(APP_FLAG)) return true;
  } catch {
    /* storage blocked */
  }
  // The app's JS bridge (window.JaipurioApp, used for push login) also marks the native app.
  return /JaipurioApp/i.test(navigator.userAgent || '') || Boolean(window.JaipurioApp);
};

/**
 * True when the storefront is running inside the Jaipurio mobile app rather
 * than a normal browser. Most reliable: the app opens the site with
 * `?source=app` (remembered for the visit) or adds "JaipurioApp" to its user
 * agent. Falls back to spotting an Android/iOS WebView or an installed PWA.
 */
export const isInApp = () => {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const v = params.get('source') || params.get('app');
    if (v === 'app' || v === '1') sessionStorage.setItem(APP_FLAG, '1');
    if (sessionStorage.getItem(APP_FLAG)) return true;
  } catch {
    /* storage blocked — rely on the checks below */
  }
  const ua = navigator.userAgent || '';
  if (/JaipurioApp/i.test(ua) || window.JaipurioApp) return true;
  if (SOCIAL_BROWSER.test(ua)) return false;
  if (/; wv\)/.test(ua)) return true; // Android WebView
  if (/(iPhone|iPad|iPod)/.test(ua) && !/Safari/i.test(ua)) return true; // iOS WKWebView
  return !!(window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone);
};

/**
 * The screen must not zoom (pinch or double-tap) on the website or in the app
 * (owner's call, 10 Dec 2026: phone screens kept ending up zoomed in).
 * Android obeys the viewport tag; iOS Safari/WKWebView ignore it for pinch,
 * so the gesture events are cancelled as well.
 */
export const lockAppZoom = () => {
  if (typeof document === 'undefined') return;
  try {
    const meta = document.querySelector('meta[name="viewport"]');
    if (meta) {
      meta.setAttribute(
        'content',
        'width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no, viewport-fit=cover',
      );
    }
    document.documentElement.style.touchAction = 'pan-x pan-y'; // no pinch, no double-tap zoom
    const stop = (e) => e.preventDefault();
    ['gesturestart', 'gesturechange', 'gestureend'].forEach((t) =>
      document.addEventListener(t, stop, { passive: false }),
    );
    document.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches && e.touches.length > 1) e.preventDefault();
      },
      { passive: false },
    );
    // Some Android WebViews still end up zoomed in (an input focus, a gesture that slipped
    // through, the WebView's own zoom settings): the whole page then shows at ~2.5x and is
    // cut off on both sides. Whenever the screen is zoomed, put it back to 100% by
    // re-applying the viewport tag (changing its content makes the WebView re-read it).
    const vv = window.visualViewport;
    if (vv && meta) {
      const LOCKED = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no, viewport-fit=cover';
      let pending = 0;
      const resetZoom = () => {
        if (pending || Math.abs(vv.scale - 1) < 0.01) return;
        pending = window.setTimeout(() => {
          pending = 0;
          if (Math.abs(vv.scale - 1) < 0.01) return;
          meta.setAttribute('content', LOCKED.replace('initial-scale=1.0', 'initial-scale=1'));
          window.requestAnimationFrame(() => meta.setAttribute('content', LOCKED));
        }, 150);
      };
      vv.addEventListener('resize', resetZoom);
      window.addEventListener('pageshow', resetZoom);
      document.addEventListener('visibilitychange', resetZoom);
      resetZoom();
    }
  } catch {
    /* never block the app because of this */
  }
};

/**
 * True inside an Android/iOS WebView (our apps, whatever their user agent says). A WebView cannot
 * receive web push: the app registers its own push token, so the website's "Turn on notifications"
 * card has nothing to do there (QA 11 Dec 2026: "turn on notification not working").
 * An installed web app (PWA) is not a WebView and keeps web push.
 */
export const isWebView = () => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (SOCIAL_BROWSER.test(ua)) return false;
  return isNativeApp() || /; wv\)/.test(ua) || /Dart\//.test(ua) || ((/(iPhone|iPad|iPod)/.test(ua) && !/Safari/i.test(ua)) && !navigator.standalone);
};
