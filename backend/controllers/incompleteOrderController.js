const IncompleteOrder = require('../models/incompleteOrderModel');
const PaymentTransaction = require('../models/paymentTransactionModel');
const { nextIncompleteCode, } = require('../utils/marketplace');

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

// A checkout older than this with no payment is "Abandoned"; newer ones may still be paying.
const STILL_PAYING_MS = 30 * 60 * 1000;

/**
 * Online checkouts that never became an order: the customer opened Razorpay/Cashfree and the
 * payment was not completed (closed, failed, or still open). These are real records, so the list
 * keeps updating as customers check out. Sellers see only checkouts that held their products.
 */
const unfinishedCheckouts = async ({ vendorId } = {}) => {
  const filter = { order: null, status: { $in: ['initiated', 'failed'] } };
  if (vendorId) filter['items.vendor'] = vendorId;
  const rows = await PaymentTransaction.find(filter)
    .populate('user', 'name mobile email')
    .sort('-createdAt')
    .limit(500)
    .lean();
  return rows.map((txn) => {
    const items = (txn.items || []).filter((it) => !vendorId || String(it.vendor) === String(vendorId));
    const amount = vendorId ? items.reduce((s, it) => s + Number(it.lineTotal || 0), 0) : txn.amount;
    const old = Date.now() - new Date(txn.createdAt).getTime() > STILL_PAYING_MS;
    return {
      id: txn._id,
      code: `CHK-${String(txn._id).slice(-6).toUpperCase()}`,
      customer: txn.user?.name || 'Customer',
      phone: txn.user?.mobile || '',
      email: txn.user?.email || '',
      amount: inr(amount),
      amountValue: Number(amount || 0),
      status: txn.status === 'failed' ? 'Payment failed' : old ? 'Abandoned' : 'Awaiting payment',
      reason: txn.errorMessage || '',
      gateway: txn.gateway,
      items: items.map((it) => ({ name: it.name, qty: it.qty, amount: it.lineTotal })),
      source: 'checkout',
      createdAt: txn.createdAt,
    };
  });
};

const listIncompleteOrders = async (req, res) => {
  try {
    // Abandoned carts hold customer names, phones and emails: admin sees all, a vendor its own, nobody else.
    if (req.user?.role !== 'admin' && req.user?.role !== 'vendor') {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }
    const vendorId = req.user.role === 'vendor' ? req.user._id : null;
    const filter = vendorId ? { vendor: vendorId } : {};
    const [saved, checkouts] = await Promise.all([
      IncompleteOrder.find(filter).sort('-createdAt').lean(),
      unfinishedCheckouts({ vendorId }),
    ]);
    const data = [
      ...checkouts,
      ...saved.map((row) => ({
        id: row._id,
        code: row.code,
        customer: row.customer,
        phone: row.phone || '',
        email: row.email || '',
        amount: inr(row.amount),
        amountValue: Number(row.amount || 0),
        status: row.status,
        items: row.items || [],
        source: 'saved',
        createdAt: row.createdAt,
      })),
    ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.status(200).json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const createIncompleteOrder = async (req, res) => {
  try {
    const row = await IncompleteOrder.create({
      code: req.body.code || await nextIncompleteCode(IncompleteOrder),
      customer: req.body.customer || 'Guest',
      email: req.body.email || '',
      phone: req.body.phone || '',
      amount: Number(req.body.amount || 0),
      status: req.body.status || 'Abandoned',
      items: req.body.items || [],
      vendor: req.body.vendor || (req.user.role === 'vendor' ? req.user._id : undefined),
    });
    res.status(201).json({ success: true, data: row });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  listIncompleteOrders,
  createIncompleteOrder,
  unfinishedCheckouts,
};
