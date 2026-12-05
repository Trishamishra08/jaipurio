// Product ratings from approved customer reviews only (same maths as attachRatings in
// controllers/productController.js). Never from the stored product.rating / product.reviews.
const mongoose = require('mongoose');

const roundRating = (sum, count) => (count ? Math.round((sum / count) * 10) / 10 : 0);

/** Map of productId -> { rating, reviews } for products with at least one approved review. */
async function ratingsFor(Review, productIds) {
  const ids = (productIds || [])
    .filter((id) => id && mongoose.Types.ObjectId.isValid(String(id)))
    .map((id) => new mongoose.Types.ObjectId(String(id)));
  if (!Review || !ids.length) return new Map();
  const rows = await Review.aggregate([
    { $match: { isApproved: true, product: { $in: ids } } },
    { $group: { _id: '$product', sum: { $sum: '$rating' }, count: { $sum: 1 } } },
  ]);
  return new Map((rows || []).map((r) => [String(r._id), { rating: roundRating(r.sum, r.count), reviews: r.count }]));
}

module.exports = { roundRating, ratingsFor };
