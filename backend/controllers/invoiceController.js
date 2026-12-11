const Order = require('../models/orderModel');
const Vendor = require('../models/vendorModel');
const EcommerceInvoice = require('../models/ecommerceInvoiceModel');

const sameId = (a, b) => a != null && b != null && String(a._id || a) === String(b._id || b);
const invoiceNumberOf = (order) => `INV-${order.orderNumber || String(order._id).slice(-8).toUpperCase()}`;
const round = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Upserts the admin "Invoices" record of an order (number, customer, amounts, paid or not).
 * Derived from the order, never the other way round. Safe to call on every change.
 */
const syncInvoiceRecord = async (order) => {
  if (!order?._id) return null;
  return EcommerceInvoice.findOneAndUpdate(
    { order: order._id },
    {
      $set: {
        invoiceNumber: invoiceNumberOf(order),
        order: order._id,
        orderNumber: order.orderNumber || '',
        customerName: order.customerName || order.user?.name || '',
        customerEmail: order.customerEmail || order.user?.email || '',
        amount: order.totalPrice || 0,
        tax: order.taxPrice || 0,
        status: order.paymentStatus === 'Paid' || order.isPaid ? 'Paid' : order.paymentStatus === 'Refunded' ? 'Refunded' : 'Unpaid',
      },
      $setOnInsert: { issuedAt: order.createdAt || new Date() },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
};

/**
 * GET /api/orders/:id/invoice — the data for a printable invoice.
 * The customer gets their own order; a seller gets only their own items (their own invoice);
 * the admin gets the whole order.
 */
const getOrderInvoice = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id).populate('user', 'name email mobile').lean();
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    const role = req.user?.role;
    const isVendor = role === 'vendor';
    if (role !== 'admin' && !isVendor && !sameId(order.user, req.user?._id)) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }
    let items = order.orderItems || [];
    if (isVendor) {
      items = items.filter((it) => sameId(it.vendor, req.user._id));
      if (!items.length) return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    const vendorIds = [...new Set(items.map((it) => String(it.vendor || '')).filter(Boolean))];
    const vendors = await Vendor.find({ _id: { $in: vendorIds } })
      .select('storeName businessName gstNumber businessAddress city state')
      .lean();
    const sellerOf = (id) => {
      const v = vendors.find((x) => sameId(x, id));
      return v
        ? {
            id: String(v._id),
            storeName: v.storeName || v.businessName || '',
            businessName: v.businessName || '',
            gstNumber: v.gstNumber || '',
            address: [v.businessAddress, v.city, v.state].filter(Boolean).join(', '),
          }
        : { id: '', storeName: 'Jaipurio', businessName: 'Jaipurio', gstNumber: '', address: '' };
    };

    const lines = items.map((it) => {
      const lineTotal = it.lineTotal != null ? it.lineTotal : Number(it.price || 0) * Number(it.qty || 0);
      return {
        name: it.name,
        qty: Number(it.qty || 0),
        price: Number(it.price || 0),
        lineTotal: round(lineTotal),
        status: it.status,
        seller: sellerOf(it.vendor).storeName,
      };
    });
    const itemsTotal = round(lines.reduce((s, l) => s + l.lineTotal, 0));
    const taxRate = Number(order.taxRate || 0);
    const whole = !isVendor;

    // A seller's invoice covers only its items: the order-level discount, delivery and COD fee
    // belong to the whole order and are shown only on the full invoice.
    const totals = whole
      ? {
          subtotal: round(order.itemsPrice),
          discount: round(order.discountAmount),
          shipping: round(order.shippingPrice),
          total: round(order.totalPrice),
          taxIncluded: round(order.taxPrice),
        }
      : {
          subtotal: itemsTotal,
          discount: 0,
          shipping: 0,
          total: itemsTotal,
          taxIncluded: taxRate ? round(itemsTotal - itemsTotal / (1 + taxRate / 100)) : 0,
        };
    if (whole && totals.subtotal - totals.discount + totals.shipping < totals.total - 0.01) {
      totals.otherCharges = round(totals.total - (totals.subtotal - totals.discount + totals.shipping)); // e.g. COD fee
    }

    if (whole) syncInvoiceRecord(order).catch(() => {});

    res.status(200).json({
      success: true,
      data: {
        invoiceNumber: isVendor ? `${invoiceNumberOf(order)}-${String(req.user._id).slice(-4).toUpperCase()}` : invoiceNumberOf(order),
        orderNumber: order.orderNumber || String(order._id).slice(-8).toUpperCase(),
        orderId: String(order._id),
        date: order.createdAt,
        paidAt: order.paidAt || null,
        paymentMethod: order.paymentMethod === 'COD' ? 'Cash on Delivery' : 'Paid online',
        paymentStatus: order.paymentStatus || (order.isPaid ? 'Paid' : 'Unpaid'),
        orderStatus: order.orderStatus,
        couponCode: whole ? order.couponCode || '' : '',
        taxRate,
        buyer: {
          name: order.customerName || order.user?.name || 'Customer',
          phone: order.customerPhone || order.shippingAddress?.phone || order.user?.mobile || '',
          email: order.customerEmail || order.user?.email || '',
        },
        shipTo: order.shippingAddress || {},
        sellers: [...vendorIds.map(sellerOf), ...(items.some((it) => !it.vendor) ? [sellerOf(null)] : [])],
        items: lines,
        totals,
        scope: isVendor ? 'seller' : 'order',
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = { getOrderInvoice, syncInvoiceRecord, invoiceNumberOf };
