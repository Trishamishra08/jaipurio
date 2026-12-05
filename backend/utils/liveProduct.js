// What counts as a live product, in one place.
// Internal QA listings (SKU starts with QA-TEST-) are never shown to shoppers or listed in a
// sitemap, even while their record is still "Published" in the database.
// Products of a blocked seller (vendorBlocked, copied from Vendor.isBlocked by
// services/contentEvents.js) are not live either.
const TEST_SKU = /^QA-TEST-/i;

const LIVE_PRODUCT = {
  $or: [{ lifecycle: 'Published' }, { status: 'approved' }],
  sku: { $not: TEST_SKU },
  vendorBlocked: { $ne: true },
};

const isTestProduct = (p) => TEST_SKU.test(String((p && p.sku) || ''));

const isLiveProduct = (p) =>
  Boolean(p) && (p.lifecycle === 'Published' || p.status === 'approved') && !isTestProduct(p) && p.vendorBlocked !== true;

/**
 * Route middleware for PUT /api/products/:id. Owner rule: the slug (URL) of a live product
 * does not change from the vendor side. A vendor's slug edits on a live product are dropped
 * (the stored slug is kept); an admin may change it and services/contentEvents.js then adds
 * the 301 from the old URL.
 */
const lockLiveSlug = (Product = null) => async (req, res, next) => {
  try {
    if (!req.user || req.user.role === 'admin' || !req.body) return next();
    const M = Product || require('../models/productModel');
    const p = await M.findById(req.params.id).select('slug lifecycle status sku vendorBlocked seo.general.slug').lean();
    if (p && isLiveProduct(p) && p.slug) {
      req.body.slug = p.slug;
      if (req.body.seo && req.body.seo.general && typeof req.body.seo.general === 'object') req.body.seo.general.slug = p.slug;
    }
  } catch {
    /* the controller answers 404 / 500 itself */
  }
  return next();
};

module.exports = { TEST_SKU, LIVE_PRODUCT, isTestProduct, isLiveProduct, lockLiveSlug };
