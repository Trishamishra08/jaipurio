// Last answer of a public storefront request, kept in localStorage so the next
// visit (or a refresh) draws the real page at once instead of placeholder data.
// Only for settings and the category tree: never for prices, carts or anything
// personal. Every page load still asks the server and saves the new answer.
const PREFIX = 'jp_cache_v1:';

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
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the page still works, just without the head start */
  }
};
