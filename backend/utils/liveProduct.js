// What counts as a live product, in one place.
// Internal QA listings (SKU starts with QA-TEST-) are never shown to shoppers or listed in a
// sitemap, even while their record is still "Published" in the database.
const TEST_SKU = /^QA-TEST-/i;

const LIVE_PRODUCT = {
  $or: [{ lifecycle: 'Published' }, { status: 'approved' }],
  sku: { $not: TEST_SKU },
};

const isTestProduct = (p) => TEST_SKU.test(String((p && p.sku) || ''));

module.exports = { TEST_SKU, LIVE_PRODUCT, isTestProduct };
