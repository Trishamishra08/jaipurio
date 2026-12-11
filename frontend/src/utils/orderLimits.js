/**
 * The most of one product a customer may put in the bag: the seller's "Maximum order quantity"
 * and, when stock is counted, the pieces left. The server checks the same at checkout
 * (backend/services/stock.js); this keeps the bag from going past it (QA 11 Dec 2026).
 */
export const maxOrderQty = (product = {}) => {
  let max = Infinity;
  const maxQty = Number(product.maxQty) || 0;
  if (maxQty > 0) max = maxQty;
  const counted = product.stockCounted !== false && product.stock !== undefined && product.stock !== null;
  if (counted && product.trackQuantity !== false && !product.hasVariants) {
    max = Math.min(max, Math.max(0, Number(product.stock) || 0));
  }
  return max;
};

/** Short reason for the limit, for a message under the quantity picker. */
export const limitMessage = (product = {}) => {
  const max = maxOrderQty(product);
  if (!Number.isFinite(max)) return '';
  const maxQty = Number(product.maxQty) || 0;
  if (maxQty > 0 && max === maxQty) return `You can order at most ${max} of this product.`;
  return max > 0 ? `Only ${max} left in stock.` : 'This product is out of stock.';
};
