// Redirect collection, applied: an in-process map of active redirects (from -> {to, type}),
// loaded once and kept 5 minutes, dropped at once when a Redirect changes (contentEvents).

const TTL_MS = 5 * 60_000;
const ACTIVE = ['Published', 'active', 'Active'];

let cache = { map: null, at: 0 };

const normalize = (p) => {
  let s = String(p || '').trim().split('?')[0].split('#')[0];
  try {
    if (/^https?:\/\//i.test(s)) s = new URL(s).pathname;
  } catch {
    /* keep */
  }
  if (!s.startsWith('/')) s = `/${s}`;
  if (s.length > 1) s = s.replace(/\/+$/, '');
  return s;
};

async function loadMap(Redirect) {
  if (cache.map && Date.now() - cache.at < TTL_MS) return cache.map;
  const M = Redirect || require('../models/redirectModel');
  const rows = await M.find({ status: { $in: ACTIVE } }).select('from to type').lean();
  const map = new Map();
  for (const r of rows || []) if (r.from && r.to) map.set(normalize(r.from), { to: r.to, type: String(r.type) === '302' ? 302 : 301 });
  cache = { map, at: Date.now() };
  return map;
}

/** { to, status } for a path, or null. Follows up to 5 hops; stops on loops. */
async function lookup(path, Redirect) {
  const map = await loadMap(Redirect);
  let cur = normalize(path);
  const seen = new Set([cur]);
  let hit = null;
  for (let i = 0; i < 5; i++) {
    const r = map.get(cur);
    if (!r) break;
    // Any temporary hop makes the whole chain temporary.
    hit = { to: r.to, status: hit?.status === 302 || r.type === 302 ? 302 : 301 };
    if (!r.to.startsWith('/')) break;
    const next = normalize(r.to);
    if (seen.has(next)) return null; // loop: serve the page as is
    seen.add(next);
    cur = next;
  }
  if (!hit) return null;
  if (normalize(hit.to) === normalize(path)) return null;
  return hit;
}

const reset = () => {
  cache = { map: null, at: 0 };
};

module.exports = { lookup, reset, normalize };
