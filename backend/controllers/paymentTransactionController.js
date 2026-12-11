const PaymentTransaction = require('../models/paymentTransactionModel');
const Earning = require('../models/earningModel');
// Registered here so populate('user' / 'order') never depends on load order.
require('../models/userModel');
require('../models/orderModel');

const ABANDON_AFTER_MS = 30 * 60 * 1000;

/**
 * What an admin needs to read a payment row without guessing (QA 63, 66, 67):
 *  - who paid and who received it (customer -> Jaipurio, or Jaipurio -> customer for a refund),
 *  - a plain status: a checkout left "initiated" for 30+ minutes is shown as "Abandoned (not paid)",
 *    a paid order that was later cancelled shows "Paid, order cancelled",
 *  - a readable order label when the payment never became an order.
 * The stored status is not changed here; this is display only.
 */
function describeTransaction(r) {
  const order = r.order && typeof r.order === 'object' ? r.order : null;
  const customer = r.user && typeof r.user === 'object' ? r.user : null;
  const who = customer ? (customer.name || customer.email || customer.phone || 'Customer') : 'Guest / unknown customer';
  const age = Date.now() - new Date(r.createdAt).getTime();
  let statusLabel;
  switch (r.status) {
    case 'success':
      statusLabel = order && /cancel/i.test(order.orderStatus || '') ? 'Paid, order cancelled' : 'Paid';
      break;
    case 'failed': statusLabel = 'Payment failed'; break;
    case 'refunded': statusLabel = 'Refunded'; break;
    case 'processing': statusLabel = age > ABANDON_AFTER_MS ? 'Abandoned (not paid)' : 'Processing'; break;
    default: statusLabel = age > ABANDON_AFTER_MS ? 'Abandoned (not paid)' : 'Awaiting payment';
  }
  const orderLabel = r.orderNumber || order?.orderNumber
    ? `#${r.orderNumber || order.orderNumber}`
    : r.status === 'success'
      ? 'Paid, order being created'
      : `No order (checkout ${r.gatewayOrderId ? r.gatewayOrderId.slice(-8) : String(r._id).slice(-6)})`;
  return {
    ...r,
    id: String(r._id),
    order: order ? order._id : r.order,
    orderStatus: order?.orderStatus || '',
    orderLabel,
    customerName: who,
    customerContact: customer ? (customer.phone || customer.email || '') : '',
    fromTo: r.status === 'refunded' ? `Jaipurio → ${who}` : `${who} → Jaipurio`,
    statusLabel,
  };
}

// @desc    Totals for the cards on the Transactions page (QA 64)
// @route   GET /api/payments/summary
const transactionSummary = async (req, res) => {
  try {
    const [byStatus, commission] = await Promise.all([
      PaymentTransaction.aggregate([{ $group: { _id: '$status', amount: { $sum: '$amount' }, count: { $sum: 1 } } }]),
      Earning.aggregate([
        { $match: { status: { $nin: ['Refunded', 'Reversed'] } } },
        { $group: { _id: null, commission: { $sum: '$commissionAmount' }, sellers: { $sum: '$netEarning' } } },
      ]),
    ]);
    const pick = (k) => byStatus.find((x) => x._id === k) || { amount: 0, count: 0 };
    res.json({
      success: true,
      data: {
        collected: pick('success').amount,
        paidCount: pick('success').count,
        refunded: pick('refunded').amount,
        refundedCount: pick('refunded').count,
        failedCount: pick('failed').count,
        pendingCount: pick('initiated').count + pick('processing').count,
        adminEarning: commission[0]?.commission || 0,
        sellerEarning: commission[0]?.sellers || 0,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    List payment transactions (optionally filtered by status)
// @route   GET /api/payments/transactions?status=success
// @route   GET /api/payments/logs (same data, unfiltered by default, most-recent-first)
const listTransactions = async (req, res) => {
  try {
    const q = String(req.query.q || req.query.search || '').trim();
    const status = req.query.status;
    const gateway = req.query.gateway;
    const filter = {};
    if (status) filter.status = String(status).includes(',') ? { $in: String(status).split(',') } : status;
    if (gateway) filter.gateway = gateway;
    if (q) {
      filter.$or = [
        { orderNumber: { $regex: q, $options: 'i' } },
        { gatewayOrderId: { $regex: q, $options: 'i' } },
        { gatewayPaymentId: { $regex: q, $options: 'i' } },
      ];
    }
    const limit = Math.min(Number(req.query.limit) || 500, 1000);
    const skip = Math.max(Number(req.query.skip) || 0, 0);
    const [rows, total] = await Promise.all([
      PaymentTransaction.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('user', 'name email phone')
        .populate('order', 'orderNumber orderStatus paymentStatus paymentMethod')
        .lean(),
      PaymentTransaction.countDocuments(filter),
    ]);
    res.json({ success: true, data: rows.map(describeTransaction), total });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getTransactionById = async (req, res) => {
  try {
    const doc = await PaymentTransaction.findById(req.params.id).populate('order', 'orderNumber').lean();
    if (!doc) return res.status(404).json({ success: false, message: 'Not found' });
    res.json({ success: true, data: { ...doc, id: String(doc._id) } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const updateTransaction = async (req, res) => {
  try {
    const payload = {};
    if (req.body.status) payload.status = req.body.status;
    const doc = await PaymentTransaction.findByIdAndUpdate(req.params.id, payload, {
      new: true,
      runValidators: true,
    });
    if (!doc) return res.status(404).json({ success: false, message: 'Not found' });
    res.json({ success: true, data: { ...doc.toObject(), id: String(doc._id) } });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const deleteTransaction = async (req, res) => {
  try {
    const doc = await PaymentTransaction.findByIdAndDelete(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: 'Not found' });
    res.json({ success: true, data: { id: String(doc._id) } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/** Best-effort logger used by the checkout/payment flow — never throws. */
const logTransaction = async (fields) => {
  try {
    await PaymentTransaction.create(fields);
  } catch (err) {
    console.error('PaymentTransaction log failed:', err.message);
  }
};

module.exports = {
  listTransactions,
  transactionSummary,
  getTransactionById,
  updateTransaction,
  deleteTransaction,
  logTransaction,
};
