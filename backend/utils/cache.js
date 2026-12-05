const { cacheGet, cacheSet, cacheDel, indexAdd, indexTake } = require('../config/redis');
const { optimizeMediaUrls } = require('./imageOptimize');

const PREFIX = 'jaipurio:catalog:v1:';

const CATALOG_KEYS = {
  products: `${PREFIX}products`,
  categories: `${PREFIX}categories`,
  banners: `${PREFIX}banners`,
  offers: `${PREFIX}offers`,
  settings: `${PREFIX}settings`,
  testimonials: `${PREFIX}testimonials`,
  instagram: `${PREFIX}instagram`,
  blogs: `${PREFIX}blogs`,
  coupons: `${PREFIX}coupons-public`,
  policies: `${PREFIX}policies`,
  locations: `${PREFIX}locations`
};

const catalogKey = (name, extra) => {
  const base = CATALOG_KEYS[name] || `${PREFIX}${name}`;
  return extra ? `${base}:${extra}` : base;
};

// A change to one kind of record also changes these cached lists.
const DEPENDENTS = {
  products: ['products', 'product-categories', 'product-related', 'product-offers', 'categories', 'category-resolve'],
  categories: ['categories', 'product-categories', 'category-resolve', 'products'],
  blogs: ['blogs', 'blog-related'],
  offers: ['offers', 'product-offers'],
};

const indexKey = (name) => `${PREFIX}idx:${name}`;

/** Deletes the base key and every variant (params/query) of each name and its dependents. */
const invalidateCatalog = async (...names) => {
  const all = new Set();
  names.flat().filter(Boolean).forEach((n) => (DEPENDENTS[n] || [n]).forEach((d) => all.add(d)));
  const keys = [];
  for (const name of all) {
    keys.push(catalogKey(name), ...(await indexTake(indexKey(name))));
  }
  if (keys.length) await cacheDel(...keys);
};

const clearAllCatalogCache = async () => {
  const names = new Set([...Object.keys(CATALOG_KEYS), ...Object.values(DEPENDENTS).flat(), 'countries']);
  await invalidateCatalog([...names]);
};

/** Cache key of a request: every route param and the whole query string. */
const requestKeyPart = (req) => {
  const params = req.params || {};
  const paramPart = Object.keys(params)
    .sort()
    .filter((k) => params[k] !== undefined && params[k] !== '')
    .map((k) => `${k}=${encodeURIComponent(params[k])}`)
    .join('&');
  // Query params (page/limit/search/category/sort/ids/...) are part of the key too.
  const q = req.query || {};
  const queryPart = Object.keys(q)
    .sort()
    .filter((k) => q[k] !== undefined && q[k] !== '')
    .map((k) => `${k}=${encodeURIComponent(Array.isArray(q[k]) ? q[k].join(',') : String(q[k]))}`)
    .join('&');
  return [paramPart, queryPart].filter(Boolean).join(':');
};

const cachePublic = (name, ttlSeconds = 60) => {
  return async (req, res, next) => {
    if (req.method !== 'GET') return next();

    const extra = requestKeyPart(req);
    const key = catalogKey(name, extra);

    try {
      const hit = await cacheGet(key);
      if (hit) {
        res.set('X-Cache', 'HIT');
        res.set('Cache-Control', `public, max-age=20, stale-while-revalidate=${ttlSeconds}`);
        return res.status(200).json(optimizeMediaUrls(hit));
      }
    } catch (err) {
      // Fall through to the database on cache errors
    }

    const originalJson = res.json.bind(res);
    res.json = (body) => {
      const payload = optimizeMediaUrls(body);
      const ok = res.statusCode < 400 && payload && payload.success !== false && payload.status !== 'fail';
      if (ok) {
        cacheSet(key, payload, ttlSeconds).catch(() => {});
        if (extra) indexAdd(indexKey(name), key, Math.max(ttlSeconds * 2, 3600)).catch(() => {});
      }
      if (!res.get('X-Cache')) res.set('X-Cache', 'MISS');
      res.set('Cache-Control', `public, max-age=20, stale-while-revalidate=${ttlSeconds}`);
      return originalJson(payload);
    };

    next();
  };
};

module.exports = {
  CATALOG_KEYS,
  catalogKey,
  requestKeyPart,
  DEPENDENTS,
  invalidateCatalog,
  clearAllCatalogCache,
  cachePublic
};
