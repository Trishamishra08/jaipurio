const ReturnRequest = require('../models/returnRequestModel');
const Order = require('../models/orderModel');
const Earning = require('../models/earningModel');
const { RETURN_STATUS } = require('../constants/flow');
const { nextRmaNumber, serializeReturn } = require('../utils/marketplace');
const { notify, orderRef } = require('../services/notify');
const { sendToCrm } = require('../services/crm');

const sameId = (a, b) => a != null && b != null && String(a._id || a) === String(b._id || b);

// A return is opened only by the customer who placed the order.
const canCreateReturn = (user, order) => Boolean(user && order && sameId(order.user, user._id));

// Advance / reject: the admin, or the vendor the return belongs to. Never the customer.
const canActOnReturn = (user, ret) =>
  user?.role === 'admin' || (user?.role === 'vendor' && sameId(ret?.vendor, user._id));

// Commission reversal touches only this return's vendor and only money not yet
// paid out or locked into a payout request.
const REVERSIBLE_EARNING_STATUS = ['Pending', 'Available'];
const reversalFilter = (ret) => ({
  order: ret.order,
  ...(ret.vendor ? { vendor: ret.vendor } : {}),
  status: { $in: REVERSIBLE_EARNING_STATUS },
});

const listReturns = async (req, res) => {
  try {
    const filter = req.user.role === 'vendor' ? { vendor: req.user._id } : req.user.role === 'admin' ? {} : { user: req.user._id };
    const items = await ReturnRequest.find(filter).populate('order', 'orderNumber').populate('user', 'name').sort('-createdAt');
    res.status(200).json({ success: true, data: items.map(serializeReturn) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const createReturn = async (req, res) => {
  try {
    const order = await Order.findById(req.body.orderId || req.body.order);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
    if (!canCreateReturn(req.user, order)) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }
    if (order.shipment?.status !== 'Delivered' && !order.isDelivered) {
      return res.status(400).json({ success: false, message: 'Return can be requested only after delivery' });
    }

    const reason = String(req.body.reason || '').trim();
    if (reason.length < 5) {
      return res.status(400).json({ success: false, message: 'Please tell us what is wrong with the product (a few words).' });
    }
    const kind = req.body.kind === 'Replace' || req.body.kind === 'Exchange' ? 'Replace' : 'Refund';
    // One open request per order: a second tap or a second request would confuse the seller.
    const open = await ReturnRequest.findOne({ order: order._id, status: { $nin: ['Commission reversed', 'Rejected — admin dispute available'] } }).lean();
    if (open) {
      return res.status(409).json({ success: false, message: `There is already a request (${open.rmaNumber}) for this order. You can follow it in My Orders.` });
    }
    // Which items (default: all). Only items of this order count.
    const wanted = Array.isArray(req.body.items) ? req.body.items.map(String) : [];
    const chosen = order.orderItems.filter((i) => !wanted.length || wanted.includes(String(i._id)));
    if (!chosen.length) return res.status(400).json({ success: false, message: 'Please choose the item(s) to return.' });

    const vendorId = (chosen.find((i) => i.vendor) || order.orderItems.find((i) => i.vendor))?.vendor;
    const item = await ReturnRequest.create({
      rmaNumber: await nextRmaNumber(ReturnRequest),
      order: order._id,
      vendor: vendorId,
      user: order.user,
      customer: order.customerName || req.user.name || '',
      reason,
      kind,
      items: chosen.map((i) => ({ orderItem: i._id, name: i.name, qty: i.qty })),
      photos: Number(req.body.photos || (req.body.photoUrls || []).length || 0),
      photoUrls: req.body.photoUrls || [],
      status: 'Vendor Review',
    });
    order.returnStatus = kind === 'Replace' ? 'Replace Requested' : 'Return Requested';
    order.returnReason = reason;
    order.returnAction = kind;
    await order.save();

    const returnData = { orderNumber: orderRef(order), rma: item.rmaNumber, kind: kind === 'Replace' ? 'Exchange' : 'Return', reason };
    if (vendorId) {
      notify({ event: 'vendor.return_requested', to: { vendorId }, data: returnData, relatedId: item._id, relatedModel: 'ReturnRequest' });
    }
    notify({ event: 'admin.return_requested', to: { admins: true }, data: returnData, relatedId: item._id, relatedModel: 'ReturnRequest' });

    sendToCrm({
      kind: 'complaint',
      name: order.customerName || req.user.name,
      phone: order.customerPhone,
      email: order.customerEmail,
      subject: `Return request ${item.rmaNumber}`,
      message: reason,
      ref: orderRef(order),
      source: 'return-request',
      forwarded: 'seller and admin notification, admin return list',
      data: { rma: item.rmaNumber, kind },
    }, req);

    res.status(201).json({ success: true, data: serializeReturn(item) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const advanceReturn = async (req, res) => {
  try {
    const item = await ReturnRequest.findById(req.params.id);
    if (!item) return res.status(404).json({ success: false, message: 'Return not found' });
    if (!canActOnReturn(req.user, item)) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    const index = RETURN_STATUS.indexOf(item.status);
    const nextStatus = RETURN_STATUS[Math.min(index + 1, RETURN_STATUS.indexOf('Commission reversed'))];
    item.status = nextStatus;
    await item.save();

    if (nextStatus === 'Payment status: Refunded') {
      await Order.findByIdAndUpdate(item.order, { paymentStatus: 'Refunded', returnStatus: 'Returned' });
    }
    if (item.user) {
      const order = await Order.findById(item.order).select('orderNumber totalPrice');
      const data = { orderNumber: orderRef(order || {}), kind: 'return', status: nextStatus.replace(/^Payment status:s*/, '') };
      if (nextStatus === 'Payment status: Refunded') {
        notify({ event: 'refund.processed', to: { userId: item.user }, data: { orderNumber: data.orderNumber, amount: order?.totalPrice }, relatedId: item._id, relatedModel: 'ReturnRequest' });
      } else if (nextStatus !== 'Commission reversed') {
        notify({ event: 'return.updated', to: { userId: item.user }, data, relatedId: item._id, relatedModel: 'ReturnRequest' });
      }
    }
    if (nextStatus === 'Commission reversed') {
      await Earning.updateMany(
        reversalFilter(item),
        { $set: { status: 'Reversed', reversedAt: new Date() } }
      );
    }

    res.status(200).json({ success: true, data: serializeReturn(item) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const rejectReturn = async (req, res) => {
  try {
    const item = await ReturnRequest.findById(req.params.id);
    if (!item) return res.status(404).json({ success: false, message: 'Return not found' });
    if (!canActOnReturn(req.user, item)) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }
    item.status = 'Rejected — admin dispute available';
    item.adminNote = req.body.note || '';
    await item.save();
    await Order.findByIdAndUpdate(item.order, { returnStatus: 'Return Rejected' });
    if (item.user) {
      const order = await Order.findById(item.order).select('orderNumber');
      notify({ event: 'return.updated', to: { userId: item.user }, data: { orderNumber: orderRef(order || {}), kind: 'return', status: 'rejected' }, relatedId: item._id, relatedModel: 'ReturnRequest' });
    }
    res.status(200).json({ success: true, data: serializeReturn(item) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  listReturns,
  createReturn,
  advanceReturn,
  rejectReturn,
  canCreateReturn,
  canActOnReturn,
  reversalFilter,
};
