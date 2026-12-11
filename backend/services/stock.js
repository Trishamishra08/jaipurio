/**
 * Stock follows orders (QA 11 Dec 2026: stock never went down when products sold).
 *
 * Stock is the Inventory row of a product. A product with no Inventory row has no counted
 * stock (the Sep 2026 catalogue import): it is not limited here and keeps its saved
 * "In Stock"/"Out of Stock" status. Products with Track Quantity off are not limited either.
 *
 *  - checkQuantities(items): before pricing an order; refuses more than is left and the
 *    seller's min/max per order.
 *  - takeStock(order): when the order is placed; takes each item's qty, atomically.
 *  - returnStock(order, items?): when an order or item is cancelled; puts the qty back once.
 */
const Inventory = require('../models/inventoryModel');
const Product = require('../models/productModel');
const { LOW_STOCK_THRESHOLD, stockStatusFromQty } = require('../constants/flow');
const { notify } = require('./notify');

let invalidateCatalog = async () => {};
try {
  ({ invalidateCatalog } = require('../utils/cache'));
} catch {
  /* cache is optional */
}

const productName = (p) => p?.title || p?.name || 'Product';

/** Throws a customer-readable error when a line asks for more than allowed. */
const checkQuantities = async (lines = []) => {
  // The same product can be in the bag twice (two sizes): add them up.
  const wanted = new Map();
  for (const line of lines) {
    const key = String(line.product);
    wanted.set(key, (wanted.get(key) || 0) + Number(line.quantity || line.qty || 0));
  }
  for (const [productId, qty] of wanted) {
    const product = await Product.findById(productId).select('name title minQty maxQty trackQuantity').lean();
    if (!product) continue;
    const max = Number(product.maxQty) || 0;
    const min = Number(product.minQty) || 0;
    if (max > 0 && qty > max) {
      throw new Error(`You can order at most ${max} of "${productName(product)}". Please lower the quantity in your bag.`);
    }
    if (min > 1 && qty < min) {
      throw new Error(`"${productName(product)}" is sold in a minimum of ${min}. Please raise the quantity in your bag.`);
    }
    const inv = await Inventory.findOne({ product: productId }).select('stock trackQuantity').lean();
    const tracked = inv && (inv.trackQuantity ?? product.trackQuantity ?? true);
    if (tracked && qty > Number(inv.stock || 0)) {
      const left = Math.max(0, Number(inv.stock || 0));
      throw new Error(
        left > 0
          ? `Only ${left} of "${productName(product)}" left. Please lower the quantity in your bag.`
          : `"${productName(product)}" is out of stock. Please remove it from your bag.`
      );
    }
  }
};

const afterChange = async (productId, inv) => {
  const status = stockStatusFromQty(inv.stock, inv.trackQuantity);
  if (inv.stockStatus !== status) await Inventory.updateOne({ _id: inv._id }, { $set: { stockStatus: status } });
  const product = await Product.findById(productId).select('stockStatus vendor name title');
  if (product && product.stockStatus !== status) {
    product.stockStatus = status;
    await product.save();
  }
  invalidateCatalog('products').catch(() => {});
  return product;
};

/** Takes stock for every item of a new order. Never blocks the order (it was already checked). */
const takeStock = async (order) => {
  for (const item of order.orderItems || []) {
    try {
      const qty = Number(item.qty || 0);
      if (!item.product || qty <= 0) continue;
      const inv = await Inventory.findOneAndUpdate(
        { product: item.product, trackQuantity: { $ne: false } },
        { $inc: { stock: -qty } },
        { new: true }
      );
      if (!inv) continue; // stock not counted for this product
      if (inv.stock < 0) await Inventory.updateOne({ _id: inv._id, stock: { $lt: 0 } }, { $set: { stock: 0 } });
      const left = Math.max(0, inv.stock);
      const product = await afterChange(item.product, { ...inv.toObject(), stock: left });
      const before = left + qty;
      // Tell the seller once, when stock crosses into low, and again when it runs out.
      const crossedLow = before > LOW_STOCK_THRESHOLD && left <= LOW_STOCK_THRESHOLD;
      const ranOut = before > 0 && left === 0;
      if (product?.vendor && (crossedLow || ranOut)) {
        notify({
          event: 'vendor.stock_low',
          to: { vendorId: product.vendor },
          data: { productName: productName(product), stock: left },
          relatedId: product._id,
          relatedModel: 'Product',
        });
      }
    } catch (err) {
      console.error('Stock: could not take stock for', String(item.product), err.message);
    }
  }
};

/** Puts the stock of these items (default: all) back. Call once per cancelled item. */
const returnStock = async (order, items = order.orderItems || []) => {
  for (const item of items) {
    try {
      const qty = Number(item.qty || 0);
      if (!item.product || qty <= 0) continue;
      const inv = await Inventory.findOneAndUpdate(
        { product: item.product, trackQuantity: { $ne: false } },
        { $inc: { stock: qty } },
        { new: true }
      );
      if (inv) await afterChange(item.product, inv.toObject());
    } catch (err) {
      console.error('Stock: could not return stock for', String(item.product), err.message);
    }
  }
};

module.exports = { checkQuantities, takeStock, returnStock };
