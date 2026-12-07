// Legal pages (Terms, Privacy). They open from the sign-up forms and from app-store
// listings, so they show on their own: no splash video, no shop header or bottom menu.
export const LEGAL_PATHS = ['/terms-conditions', '/terms-of-use', '/privacy-policy'];

export const isLegalPath = (pathname = '') =>
  LEGAL_PATHS.includes(String(pathname).toLowerCase().replace(/\/+$/, ''));
