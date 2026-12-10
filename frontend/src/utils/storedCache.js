// Last answer of a public storefront request, kept in localStorage so the next
// visit (or a refresh) draws the real page at once instead of a skeleton or
// placeholder data (owner's request, 10 Dec 2026). Public data only: settings,
// categories, banners and product cards. Never carts, accounts or anything personal.
// Every page load still asks the server and replaces the stored copy, so a price
// shown from here is at most one visit old for a moment; cart and checkout always
// re-price on the server.
const PREFIX = 'jp_cache_v1:';
const MAX_CHARS = 1_500_000; // one entry may not crowd out the cart and login data

export const readStored = (key) => {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const writeStored = (key, value) => {
  try {
    const raw = JSON.stringify(value);
    if (raw.length > MAX_CHARS) return;
    localStorage.setItem(PREFIX + key, raw);
  } catch {
    /* storage full or blocked: the page still works, just without the head start */
  }
};
