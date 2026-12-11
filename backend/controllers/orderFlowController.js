const Order = require('../models/orderModel');
const Earning = require('../models/earningModel');
const Product = require('../models/productModel');
const Vendor = require('../models/vendorModel');
const AffiliateEarning = require('../models/affiliateEarningModel');
const Affiliate = require('../models/affiliateModel');
const { ORDER_STATUS, SHIPMENT_STATUS } = require('../constants/flow');
const {
  serializeOrder,
  commissionForVendor,
  returnWindowDate,
} = require('../utils/marketplace');
const { processShiprocketOrder } = require('./shipping.controller');
const { notify, orderRef } = require('../services/notify');

const canAccessOrder = (req, order) => {
  if (!order) return false;
  if (req.user.role === 'admin') return true;
  if (req.user.role === 'vendor') {
    return order.orderItems.some((item) => item.vendor && item.vendor.toString() === req.user._id.toString());
  }
  return order.user && order.user.toString() === req.user._id.toString();
};

const ownsItem = (req, item) => Boolean(item?.vendor) && String(item.vendor._id || item.vendor) === String(req.user?._id);

// Seller-side actions (accept, order status, shipment, complete, delivered):
// admin, or a vendor with at least one item in the order. Never the customer.
const canManageOrder = (req, order) => {
  if (!order || !req.user) return false;
  if (req.user.role === 'admin') return true;
  if (req.user.role === 'vendor') return (order.orderItems || []).some((item) => ownsItem(req, item));
  return false;
};

const ensureEarnings = async (order) => {
  if (!order) return [];

  const existingVendorEarnings = await Earning.find({ order: order._id });
  const created = [];
  if (!existingVendorEarnings.length) {
    const Settings = require('../models/settingsModel');
    const settings = await Settings.findOne({}).select('defaultCommissionRate').lean().catch(() => null);
    for (const item of order.orderItems || []) {
      if (!item.vendor) continue;
      const vendor = await Vendor.findById(item.vendor);
      const rate = commissionForVendor(vendor, settings?.defaultCommissionRate);
      const itemTotal = item.lineTotal != null ? item.lineTotal : item.price * item.qty;
      const product = item.product ? await Product.findById(item.product).select('costPerItem') : null;
      const commissionAmount = (itemTotal * rate) / 100;
      created.push(await Earning.create({
        vendor: item.vendor,
        order: order._id,
        orderItem: item._id,
        productName: item.name,
        totalAmount: itemTotal,
        costPerItem: product?.costPerItem || 0,
        commissionRate: rate,
        commissionAmount,
        netEarning: itemTotal - commissionAmount,
        status: 'Pending',
      }));
    }
  }

  if (order.affiliate) {
    const existingAffiliateEarning = await AffiliateEarning.findOne({ order: order._id });
    if (!existingAffiliateEarning) {
      const rate = Number(order.affiliateCommissionRate || 0);
      const orderTotal = Number(order.totalPrice || 0);
      const commissionAmount = (orderTotal * rate) / 100;
      await AffiliateEarning.create({
        affiliate: order.affiliate,
        order: order._id,
        orderTotal,
        commissionRate: rate,
        commissionAmount,
        status: 'Pending',
      });
      Affiliate.findById(order.affiliate).select('user').lean().then((aff) => {
        if (aff?.user && commissionAmount > 0) {
          notify({ event: 'affiliate.commission', to: { userId: aff.user }, data: { amount: commissionAmount }, relatedId: order._id, relatedModel: 'Order' });
        }
      }).catch(() => {});
    }
  }

  return created.length ? created : existingVendorEarnings;
};

const releaseAvailableIfReady = async (order) => {
  if (order.orderStatus !== 'Completed') return;
  const closeAt = order.returnWindowClosesAt || returnWindowDate(order.completedAt || order.updatedAt);
  if (closeAt > new Date()) return;
  await Earning.updateMany(
    { order: order._id, status: 'Pending' },
    { $set: { status: 'Available', availableAt: new Date() } }
  );
  await AffiliateEarning.updateMany(
    { order: order._id, status: 'Pending' },
    { $set: { status: 'Available', availableAt: new Date() } }
  );
};

const acceptOrder = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
    if (!canManageOrder(req, order)) return res.status(403).json({ success: false, message: 'Not authorized' });
    if (order.orderStatus !== 'Payment Confirmed' && order.orderStatus !== 'Order Placed') {
      return res.status(400).json({ success: false, message: `Cannot accept from ${order.orderStatus}` });
    }
    if (order.paymentStatus !== 'Paid' && !order.isPaid && order.paymentMethod !== 'COD') {
      return res.status(400).json({ success: false, message: 'Payment is not confirmed yet' });
    }

    order.orderStatus = 'Processing';
    order.shipment = {
      number: order.shipment?.number || `SHP-${order.orderNumber || order._id.toString().slice(-6).toUpperCase()}`,
      method: order.shipment?.method || 'Default',
      status: 'Processing',
      note: order.shipment?.note || '',
    };
    await order.save();
    await ensureEarnings(order);

    // Off until SHIPROCKET_AUTO_SHIP=true: each automatic shipment is real and
    // charges the Shiprocket wallet, so it is switched on per server on purpose.
    if (process.env.SHIPROCKET_AUTO_SHIP === 'true') {
      processShiprocketOrder(order._id).catch((err) => {
        console.error('Shiprocket after vendor accept:', err.message);
      });
    }

    notify({ event: 'order.accepted', to: { userId: order.user }, data: { orderNumber: orderRef(order) }, relatedId: order._id, relatedModel: 'Order' });

    res.status(200).json({ success: true, data: serializeOrder(order) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const updateOrderTrack = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
    if (!canManageOrder(req, order)) return res.status(403).json({ success: false, message: 'Not authorized' });

    const { orderStatus, note } = req.body;
    const wasStatus = order.orderStatus;
    const wasDelivered = Boolean(order.isDelivered);
    if (note !== undefined) order.note = note;
    if (orderStatus) {
      if (!ORDER_STATUS.includes(orderStatus)) {
        return res.status(400).json({ success: false, message: 'Invalid order status' });
      }
      if (orderStatus === 'Vendor Accepts' || (orderStatus === 'Processing' && !order.shipment?.number)) {
        order.orderStatus = 'Processing';
        order.shipment = {
          number: order.shipment?.number || `SHP-${order.orderNumber || order._id.toString().slice(-6).toUpperCase()}`,
          method: order.shipment?.method || 'Default',
          status: 'Processing',
          note: order.shipment?.note || '',
        };
      } else if (orderStatus === 'Completed') {
        order.orderStatus = 'Completed';
        order.completedAt = new Date();
        order.returnWindowClosesAt = returnWindowDate();
        await ensureEarnings(order);
      } else {
        order.orderStatus = orderStatus;
      }
    }
    await order.save();
    await releaseAvailableIfReady(order);
    if (order.orderStatus !== wasStatus) {
      const data = { orderNumber: orderRef(order), status: order.orderStatus };
      if (order.orderStatus === 'Processing') {
        notify({ event: 'order.accepted', to: { userId: order.user }, data, relatedId: order._id, relatedModel: 'Order' });
      } else if (order.orderStatus === 'Completed' && !wasDelivered && !order.isDelivered) {
        notify({ event: 'order.delivered', to: { userId: order.user }, data, relatedId: order._id, relatedModel: 'Order' });
      } else if (order.orderStatus === 'Payment Confirmed') {
        notify({ event: 'order.status', to: { userId: order.user }, data, relatedId: order._id, relatedModel: 'Order' });
      }
    }
    res.status(200).json({ success: true, data: serializeOrder(order) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const updateShipmentTrack = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
    if (!canManageOrder(req, order)) return res.status(403).json({ success: false, message: 'Not authorized' });
    if (order.orderStatus === 'Order Placed' || order.orderStatus === 'Payment Confirmed') {
      return res.status(400).json({ success: false, message: 'Shipment is created only after vendor accepts' });
    }

    const { status, method, note } = req.body;
    const wasShipment = order.shipment?.status;
    if (status && !SHIPMENT_STATUS.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid shipment status' });
    }
    if (status === 'Not created') {
      return res.status(400).json({ success: false, message: 'Cannot un-create a shipment' });
    }
    // A shipment only moves forward (a stray click on an earlier step used to move it back).
    // The admin may still correct a mistake.
    if (req.user.role !== 'admin' && status && SHIPMENT_STATUS.indexOf(status) < SHIPMENT_STATUS.indexOf(wasShipment || 'Not created')) {
      return res.status(400).json({ success: false, message: `This shipment is already ${String(wasShipment).toLowerCase()}; it cannot go back to ${status.toLowerCase()}.` });
    }

    order.shipment = {
      number: order.shipment?.number || `SHP-${order.orderNumber || order._id.toString().slice(-6).toUpperCase()}`,
      method: method || (status === 'Dispatched' ? 'Dispatched' : (order.shipment?.method || 'Default')),
      status: status || order.shipment?.status || 'Processing',
      note: note !== undefined ? note : (order.shipment?.note || ''),
    };
    if (order.shipment.status === 'Delivered') {
      order.isDelivered = true;
      order.deliveredAt = new Date();
      // A vendor moves only its own items; the admin moves all.
      order.orderItems.forEach((item) => { if (req.user.role === 'admin' || ownsItem(req, item)) item.status = 'Delivered'; });
    } else if (order.shipment.status === 'Dispatched') {
      order.orderItems.forEach((item) => { if (req.user.role === 'admin' || ownsItem(req, item)) item.status = 'Dispatched'; });
    }
    await order.save();
    // Every real shipment change reaches the customer (bell + phone/browser push).
    const SHIPMENT_EVENT = { Processing: 'order.accepted', Dispatched: 'order.shipped', Delivered: 'order.delivered' };
    const shipmentEvent = order.shipment.status !== wasShipment && SHIPMENT_EVENT[order.shipment.status];
    if (shipmentEvent) {
      notify({
        event: shipmentEvent,
        to: { userId: order.user },
        data: { orderNumber: orderRef(order), awb: order.awbCode, courier: order.courierName },
        relatedId: order._id,
        relatedModel: 'Order',
      });
    }
    res.status(200).json({ success: true, data: serializeOrder(order) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const completeOrder = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
    if (!canManageOrder(req, order)) return res.status(403).json({ success: false, message: 'Not authorized' });
    const wasCompleted = order.orderStatus === 'Completed';
    order.orderStatus = 'Completed';
    order.completedAt = new Date();
    order.returnWindowClosesAt = returnWindowDate();
    await order.save();
    await ensureEarnings(order);
    await releaseAvailableIfReady(order);
    // Same rule as the status dropdown: tell the customer, unless "Delivered" was already sent.
    if (!wasCompleted && !order.isDelivered) {
      notify({ event: 'order.delivered', to: { userId: order.user }, data: { orderNumber: orderRef(order), status: order.orderStatus }, relatedId: order._id, relatedModel: 'Order' });
    }
    res.status(200).json({ success: true, data: serializeOrder(order) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const releaseEarnings = async (req, res) => {
  try {
    // Admin only (also guarded in the route). Only the admin may force a release
    // before the return window closes.
    if (req.user?.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }
    const filter = { status: 'Pending' };
    const earnings = await Earning.find(filter).populate('order');
    let moved = 0;
    const released = new Map(); // vendorId → ₹ released now
    for (const earning of earnings) {
      const order = earning.order;
      if (!order || order.orderStatus !== 'Completed') continue;
      const closeAt = order.returnWindowClosesAt || returnWindowDate(order.completedAt || order.updatedAt);
      if ((req.body?.force === true && req.user.role === 'admin') || closeAt <= new Date()) {
        earning.status = 'Available';
        earning.availableAt = new Date();
        await earning.save();
        moved += 1;
        const vid = String(earning.vendor);
        released.set(vid, (released.get(vid) || 0) + Number(earning.netEarning || 0));
      }
    }
    for (const [vendorId, amount] of released) {
      notify({ event: 'vendor.earnings_released', to: { vendorId }, data: { amount: amount || undefined } });
    }
    res.status(200).json({ success: true, message: `${moved} earning(s) moved to Available` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const listShipments = async (req, res) => {
  try {
    if (req.user?.role !== 'admin' && req.user?.role !== 'vendor') {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }
    const filter = req.user.role === 'vendor'
      ? { 'orderItems.vendor': req.user._id }
      : {};
    const orders = await Order.find(filter).populate('user', 'name email').sort('-createdAt');
    res.status(200).json({
      success: true,
      data: orders.map((order) => serializeOrder(order)),
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  acceptOrder,
  updateOrderTrack,
  updateShipmentTrack,
  completeOrder,
  releaseEarnings,
  listShipments,
  canAccessOrder,
  canManageOrder,
  ownsItem,
  ensureEarnings,
  releaseAvailableIfReady,
  serializeOrder,
};
