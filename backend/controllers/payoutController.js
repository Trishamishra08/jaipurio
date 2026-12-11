const Payout = require('../models/payoutModel');
const Earning = require('../models/earningModel');
const Vendor = require('../models/vendorModel');
const { PAYOUT_STATUS } = require('../constants/flow');
const { nextPayoutNumber, serializePayout, returnWindowDate } = require('../utils/marketplace');
const { notify } = require('../services/notify');

// Tell the seller when their payout changes state (admin changed it).
const notifyPayoutStatus = (payout, previousStatus) => {
  if (!payout?.vendor || payout.status === previousStatus) return;
  const label = { Completed: 'paid', Settled: 'paid', Processing: 'being processed', Approved: 'approved', 'Sent to bank': 'sent to bank', Refused: 'refused', Rejected: 'refused', Canceled: 'cancelled' }[payout.status];
  if (!label) return;
  notify({
    event: 'vendor.payout',
    to: { vendorId: payout.vendor._id || payout.vendor },
    data: { payoutRef: payout.payoutNumber, amount: payout.amount, status: label },
    overrides: ['Completed', 'Settled'].includes(payout.status) ? { type: 'success' } : ['Refused', 'Rejected', 'Canceled'].includes(payout.status) ? { type: 'warning' } : {},
    relatedId: payout._id,
    relatedModel: 'Payout',
  });
};

const isAdmin = (user) => user?.role === 'admin';
const sameId = (a, b) => a != null && b != null && String(a._id || a) === String(b._id || b);
const canSeePayout = (user, payout) => isAdmin(user) || (user?.role === 'vendor' && sameId(payout?.vendor, user._id));

// Bank account details go only to the admin who pays them out.
const payoutView = (payout, user) => {
  const data = serializePayout(payout);
  if (!isAdmin(user)) delete data.bankSnapshot;
  return data;
};

/**
 * Pick and lock Available earnings for a payout. Each earning is claimed with a
 * filter on its current status, so two requests racing for the same rupees can
 * never both get it. Only whole earnings are taken, oldest first, up to `amount`
 * (or all when no amount is given). Returns the locked rows.
 */
const lockEarnings = async (EarningModel, vendorId, amount) => {
  const candidates = await EarningModel.find({ vendor: vendorId, status: 'Available' }).sort('createdAt');
  const locked = [];
  let total = 0;
  for (const row of candidates) {
    const net = Number(row.netEarning || 0);
    if (amount != null && total + net > amount + 0.001) continue;
    const claimed = await EarningModel.findOneAndUpdate(
      { _id: row._id, vendor: vendorId, status: 'Available' },
      { $set: { status: 'Locked' } },
      { new: true }
    );
    if (!claimed) continue; // taken by another request meanwhile
    locked.push(claimed);
    total += Number(claimed.netEarning || 0);
  }
  return { locked, total: Math.round(total * 100) / 100 };
};

const WITHDRAWAL_FEE_RATE = Number(process.env.WITHDRAWAL_FEE_RATE || 0);

const availableBalance = async (vendorId) => {
  const rows = await Earning.find({ vendor: vendorId, status: 'Available' });
  return rows.reduce((sum, row) => sum + Number(row.netEarning || 0), 0);
};

const nextLegacyId = async () => {
  const last = await Payout.findOne({}).sort({ legacyId: -1 }).select('legacyId').lean();
  return (last?.legacyId || 0) + 1;
};

const toDbStatus = (status) => {
  const map = {
    Pending: 'Pending',
    'Pending approval': 'Pending',
    Processing: 'Processing',
    Approved: 'Processing',
    'Sent to bank': 'Processing',
    Completed: 'Completed',
    Settled: 'Completed',
    Refused: 'Refused',
    Rejected: 'Refused',
    Canceled: 'Canceled',
    Cancelled: 'Canceled',
  };
  return map[status] || status || 'Pending';
};

const findPayout = async (key) => {
  const id = String(key || '').trim();
  if (!id) return null;
  if (/^[a-fA-F0-9]{24}$/.test(id)) {
    return Payout.findById(id).populate('vendor', 'storeName fullName businessName email mobile accountHolderName bankName accountNumber ifscCode upiId');
  }
  if (/^\d+$/.test(id)) {
    return Payout.findOne({ legacyId: Number(id) }).populate(
      'vendor',
      'storeName fullName businessName email mobile accountHolderName bankName accountNumber ifscCode upiId'
    );
  }
  return Payout.findOne({ payoutNumber: id }).populate(
    'vendor',
    'storeName fullName businessName email mobile accountHolderName bankName accountNumber ifscCode upiId'
  );
};

const listPayouts = async (req, res) => {
  try {
    if (!isAdmin(req.user) && req.user?.role !== 'vendor') {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }
    const filter = req.user.role === 'vendor' ? { vendor: req.user._id } : {};
    if (req.query.status) {
      const s = toDbStatus(req.query.status);
      filter.status = { $in: [s, req.query.status, 'Pending approval', 'Approved', 'Sent to bank', 'Settled', 'Rejected'].filter(Boolean) };
      if (s === 'Pending') filter.status = { $in: ['Pending', 'Pending approval'] };
      if (s === 'Processing') filter.status = { $in: ['Processing', 'Approved', 'Sent to bank'] };
      if (s === 'Completed') filter.status = { $in: ['Completed', 'Settled'] };
      if (s === 'Refused') filter.status = { $in: ['Refused', 'Rejected'] };
    }
    const q = String(req.query.q || '').trim();
    const items = await Payout.find(filter)
      .populate('vendor', 'storeName fullName businessName email')
      .sort('-createdAt');

    let data = items.map((item) => payoutView(item, req.user));
    if (q) {
      const needle = q.toLowerCase();
      data = data.filter(
        (row) =>
          String(row.id).includes(needle) ||
          String(row.vendorName || row.vendor || '')
            .toLowerCase()
            .includes(needle) ||
          String(row.payoutNumber || '')
            .toLowerCase()
            .includes(needle)
      );
    }
    res.status(200).json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getPayoutById = async (req, res) => {
  try {
    const payout = await findPayout(req.params.id);
    if (!payout) return res.status(404).json({ success: false, message: 'Withdrawal not found' });
    if (!canSeePayout(req.user, payout)) return res.status(403).json({ success: false, message: 'Not authorized' });
    res.status(200).json({ success: true, data: payoutView(payout, req.user) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const requestPayout = async (req, res) => {
  try {
    const vendor = await Vendor.findById(req.user._id);
    if (!vendor) return res.status(404).json({ success: false, message: 'Vendor not found' });
    if (vendor.kycStatus !== 'Verified') {
      return res.status(400).json({ success: false, message: 'KYC must be verified before payout' });
    }

    const requested = req.body.amount != null && req.body.amount !== '' ? Number(req.body.amount) : null;
    if (requested != null && !(requested > 0)) {
      return res.status(400).json({ success: false, message: 'Amount must be more than zero' });
    }
    const balance = await availableBalance(vendor._id);
    if (requested != null && requested > balance + 0.001) {
      return res.status(400).json({ success: false, message: 'Amount exceeds available balance' });
    }
    // Lock first, then create the payout from exactly what was locked.
    const { locked, total } = await lockEarnings(Earning, vendor._id, requested);
    if (!locked.length || total <= 0) {
      return res.status(400).json({ success: false, message: requested != null ? 'No available earnings fit this amount. Try the full balance or a larger amount.' : 'No available balance to request' });
    }
    const amount = total;

    const fee = Math.round(amount * WITHDRAWAL_FEE_RATE * 100) / 100;
    let payout;
    try {
      const legacyId = await nextLegacyId();
      payout = await Payout.create({
        payoutNumber: await nextPayoutNumber(Payout),
        legacyId,
        vendor: vendor._id,
        amount,
        fee,
        balanceAtRequest: balance,
        paymentMethod: req.body.paymentMethod || 'Bank transfer',
        status: 'Pending',
        description: req.body.description || '',
        bankSnapshot: {
          accountHolderName: vendor.accountHolderName,
          bankName: vendor.bankName,
          accountNumber: vendor.accountNumber,
          ifscCode: vendor.ifscCode,
          upiId: vendor.upiId,
        },
        earningIds: locked.map((e) => e._id),
      });
    } catch (err) {
      // Give the rupees back if the payout could not be saved.
      await Earning.updateMany({ _id: { $in: locked.map((e) => e._id) }, status: 'Locked' }, { $set: { status: 'Available' } });
      throw err;
    }

    notify({
      event: 'admin.payout_requested',
      to: { admins: true },
      data: { vendorName: vendor.storeName || vendor.businessName || vendor.fullName, amount },
      relatedId: payout._id,
      relatedModel: 'Payout',
    });
    res.status(201).json({ success: true, data: payoutView(await payout.populate('vendor', 'storeName fullName businessName'), req.user) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const updatePayout = async (req, res) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Admin only' });
    }
    const payout = await findPayout(req.params.id);
    if (!payout) return res.status(404).json({ success: false, message: 'Withdrawal not found' });

    const body = req.body || {};
    if (body.amount != null) payout.amount = Number(body.amount);
    if (body.fee != null) payout.fee = Number(body.fee);
    if (body.paymentMethod != null) payout.paymentMethod = body.paymentMethod;
    if (body.transactionId != null) payout.transactionId = body.transactionId;
    if (body.description != null) payout.description = body.description;
    if (body.settlementNote != null) payout.settlementNote = body.settlementNote;
    if (Array.isArray(body.proofImages)) payout.proofImages = body.proofImages;

    const previousStatus = payout.status;
    if (body.status) {
      const next = toDbStatus(body.status);
      if (!PAYOUT_STATUS.includes(next)) {
        return res.status(400).json({ success: false, message: 'Invalid status' });
      }
      payout.status = next;
    }

    if (['Processing', 'Completed', 'Approved', 'Sent to bank', 'Settled'].includes(payout.status)) {
      await Earning.updateMany({ _id: { $in: payout.earningIds } }, { $set: { status: 'Cleared' } });
    }
    if (['Refused', 'Rejected', 'Canceled'].includes(payout.status)) {
      await Earning.updateMany({ _id: { $in: payout.earningIds } }, { $set: { status: 'Available' } });
    }
    if (['Completed', 'Settled'].includes(payout.status)) payout.processedAt = new Date();

    await payout.save();
    notifyPayoutStatus(payout, previousStatus);
    const refreshed = await findPayout(payout._id);
    res.status(200).json({ success: true, data: payoutView(refreshed, req.user) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const advancePayout = async (req, res) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Admin only' });
    }
    const payout = await findPayout(req.params.id);
    if (!payout) return res.status(404).json({ success: false, message: 'Payout not found' });

    const flow = ['Pending', 'Pending approval', 'Processing', 'Completed'];
    const previousStatus = payout.status;
    const current = toDbStatus(payout.status);
    let next = req.body.status ? toDbStatus(req.body.status) : null;
    if (!next) {
      if (current === 'Pending' || current === 'Pending approval') next = 'Processing';
      else if (current === 'Processing' || current === 'Approved' || current === 'Sent to bank') next = 'Completed';
      else next = current;
    }
    if (next === 'Refused' || next === 'Rejected') {
      payout.status = 'Refused';
      await Earning.updateMany({ _id: { $in: payout.earningIds } }, { $set: { status: 'Available' } });
    } else {
      payout.status = next;
      if (['Processing', 'Completed'].includes(next)) {
        await Earning.updateMany({ _id: { $in: payout.earningIds } }, { $set: { status: 'Cleared' } });
      }
    }
    if (payout.status === 'Completed') payout.processedAt = new Date();
    payout.settlementNote = req.body.note || payout.settlementNote;
    if (req.body.transactionId) payout.transactionId = req.body.transactionId;
    await payout.save();
    notifyPayoutStatus(payout, previousStatus);
    const refreshed = await findPayout(payout._id);
    res.status(200).json({ success: true, data: payoutView(refreshed, req.user) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const deletePayout = async (req, res) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Admin only' });
    }
    const payout = await findPayout(req.params.id);
    if (!payout) return res.status(404).json({ success: false, message: 'Withdrawal not found' });
    if (!['Pending', 'Pending approval', 'Refused', 'Canceled', 'Rejected'].includes(toDbStatus(payout.status))) {
      return res.status(400).json({ success: false, message: 'Only pending/refused withdrawals can be deleted' });
    }
    if (['Pending', 'Pending approval'].includes(toDbStatus(payout.status))) {
      await Earning.updateMany({ _id: { $in: payout.earningIds } }, { $set: { status: 'Available' } });
    }
    await payout.deleteOne();
    res.status(200).json({ success: true, message: 'Withdrawal deleted' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const earningsSummary = async (req, res) => {
  try {
    if (!isAdmin(req.user) && req.user?.role !== 'vendor') {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }
    const vendorId = req.user.role === 'vendor' ? req.user._id : req.query.vendorId;
    if (!vendorId) return res.status(400).json({ success: false, message: 'Vendor required' });
    const earnings = await Earning.find({ vendor: vendorId }).populate('order', 'orderNumber orderStatus totalPrice completedAt returnWindowClosesAt createdAt').sort('-createdAt');
    const buckets = { Pending: 0, Available: 0, Locked: 0, Cleared: 0, Refunded: 0, Reversed: 0 };
    let commission = 0;
    let cost = 0;
    earnings.forEach((e) => {
      buckets[e.status] = (buckets[e.status] || 0) + Number(e.netEarning || 0);
      if (e.status !== 'Refunded' && e.status !== 'Reversed') commission += Number(e.commissionAmount || 0);
      cost += Number(e.costPerItem || 0);
    });
    // When pending money unlocks: the return window of a completed order (7 days after completion).
    // Orders not completed yet have no date: they unlock 7 days after they are completed.
    const unlockOf = (e) => (e.order?.orderStatus === 'Completed' ? (e.order.returnWindowClosesAt || returnWindowDate(e.order.completedAt)) : null);
    const pendingDates = earnings.filter((e) => e.status === 'Pending').map(unlockOf).filter(Boolean).map((d) => new Date(d));
    const nextReleaseAt = pendingDates.length ? new Date(Math.min(...pendingDates)) : null;
    const vendor = req.user.role === 'vendor' ? await Vendor.findById(vendorId).select('kycStatus bankName accountNumber ifscCode accountHolderName upiId').lean() : null;
    res.status(200).json({
      success: true,
      data: {
        nextReleaseAt,
        withdrawalFeeRate: WITHDRAWAL_FEE_RATE,
        payoutAccount: vendor ? {
          kycStatus: vendor.kycStatus,
          bankName: vendor.bankName || '',
          accountHolderName: vendor.accountHolderName || '',
          accountEnding: vendor.accountNumber ? String(vendor.accountNumber).slice(-4) : '',
          ifscCode: vendor.ifscCode || '',
          upiId: vendor.upiId || '',
        } : null,
        pending: buckets.Pending,
        available: buckets.Available,
        cleared: buckets.Cleared,
        locked: buckets.Locked,
        commission,
        cost,
        availableNow: await availableBalance(vendorId),
        rows: earnings.map((e) => ({
          id: e._id,
          order: e.order?.orderNumber || e.order?._id,
          status: e.order?.orderStatus,
          earningStatus: e.status,
          total: e.totalAmount,
          net: e.netEarning,
          commission: e.commissionAmount,
          productName: e.productName,
          availableOn: e.status === 'Pending' ? unlockOf(e) : e.availableAt || null,
          createdAt: e.createdAt,
        })),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  listPayouts,
  getPayoutById,
  requestPayout,
  updatePayout,
  advancePayout,
  deletePayout,
  earningsSummary,
  lockEarnings,
  canSeePayout,
  payoutView,
};
