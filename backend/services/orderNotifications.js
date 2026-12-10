const { notify, orderRef, orderVendorIds } = require('./notify');
const { sendToCrm } = require('./crm');

const itemQty = (i) => Number(i.qty ?? i.quantity) || 1;
/** Line total as charged: the saved lineTotal, else unit price × quantity. */
const itemTotal = (i) => (Number.isFinite(Number(i.lineTotal)) && i.lineTotal != null ? Number(i.lineTotal) : (Number(i.price) || 0) * itemQty(i));

/**
 * Notifications that go out when a new order is created:
 * the customer, every seller whose items are in it, and the admins.
 * Never throws (notify() swallows its own errors).
 *
 * @param {object} order  saved Order document
 * @param {{ paid: boolean }} opts  paid = online payment verified, otherwise COD
 */
async function notifyOrderCreated(order, { paid = false } = {}) {
  const orderNumber = orderRef(order);
  const total = order.totalPrice;
  const id = order._id;

  sendToCrm({
    kind: 'order',
    name: order.customerName,
    phone: order.customerPhone,
    email: order.customerEmail,
    subject: `New order ${orderNumber}`,
    ref: orderNumber,
    source: 'order-placed',
    forwarded: 'customer, seller and admin notification, admin order list',
    data: { total, cod: !paid, items: (order.orderItems || []).length, city: order.shippingAddress?.city },
  });

  await notify({
    event: paid ? 'order.paid' : 'order.placed',
    to: { userId: order.user },
    data: { orderNumber, total, cod: !paid },
    relatedId: id,
    relatedModel: 'Order',
  });

  for (const vendorId of orderVendorIds(order)) {
    const items = (order.orderItems || []).filter((i) => String(i.vendor?._id || i.vendor) === vendorId);
    await notify({
      event: 'vendor.order_new',
      to: { vendorId },
      data: {
        orderNumber,
        // Orders store the quantity as `qty` (models/orderModel.js); reading `quantity` made a
        // 2-piece order show "1 item" and one piece's price (QA, 10 Dec 2026).
        itemCount: items.reduce((n, i) => n + itemQty(i), 0),
        amount: items.reduce((s, i) => s + itemTotal(i), 0),
        cod: !paid,
        orderId: String(id),
      },
      relatedId: id,
      relatedModel: 'Order',
    });
  }

  await notify({
    event: 'admin.order_new',
    to: { admins: true },
    data: { orderNumber, total, cod: !paid, orderId: String(id), customer: order.shippingAddress?.fullName || order.shippingAddress?.name },
    relatedId: id,
    relatedModel: 'Order',
  });
}

module.exports = { notifyOrderCreated, itemQty, itemTotal };
