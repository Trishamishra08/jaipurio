// One way to show record ids across the admin and seller panels: the last 6 characters of a
// database id, upper-case (64b0…9f2a1c is shown as "#9F2A1C"). Easy to read out and to
// type into a search box; the full id stays available (hover, click to copy, URLs, exports).
const OBJECT_ID = /^[a-f0-9]{24}$/i;

export const isObjectId = (v) => OBJECT_ID.test(String(v ?? ''));

export const shortId = (v) => {
  const s = String(v ?? '').trim();
  if (!s) return '';
  return isObjectId(s) ? s.slice(-6).toUpperCase() : s;
};

/** True when `term` finds this id: full id, its short form, or with a leading '#'. */
export const idMatches = (id, term) => {
  const t = String(term ?? '').trim().replace(/^#/, '').toLowerCase();
  if (!t || id == null) return false;
  const full = String(id).toLowerCase();
  return full.includes(t) || shortId(id).toLowerCase().includes(t);
};
