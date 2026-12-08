import React from 'react';

/** Waiting for the seller/admin to accept: paid online, or Cash on Delivery just placed. */
export const isAwaitingApproval = (order = {}) =>
  order.orderStatus === 'Payment Confirmed' || (order.orderStatus === 'Order Placed' && order.paymentMethod === 'COD');

export const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export const paymentLabel = (order = {}) =>
  order.paymentMethod === 'COD'
    ? `Cash on Delivery · ${order.paymentStatus || 'Unpaid'}`
    : `${order.paymentMethod || 'Online'} · ${order.paymentStatus || ''}`;

const STATUS_STYLE = {
  'Order Placed': 'bg-amber-50 text-amber-700 border-amber-200',
  'Payment Confirmed': 'bg-amber-50 text-amber-700 border-amber-200',
  Processing: 'bg-blue-50 text-blue-700 border-blue-200',
  Completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

export const StatusBadge = ({ order }) => {
  const waiting = isAwaitingApproval(order);
  return (
    <span
      className={`inline-block whitespace-nowrap px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
        waiting ? STATUS_STYLE['Order Placed'] : STATUS_STYLE[order.orderStatus] || 'bg-slate-100 text-slate-600 border-slate-200'
      }`}
    >
      {waiting ? 'Waiting for approval' : order.orderStatus}
    </span>
  );
};

const Row = ({ label, children }) =>
  children ? (
    <div className="flex gap-2 text-xs">
      <span className="w-28 shrink-0 text-slate-500">{label}</span>
      <span className="text-slate-800 break-words min-w-0">{children}</span>
    </div>
  ) : null;

/**
 * The whole order on one screen: customer, delivery address, payment, every item, totals.
 * viewer="vendor": the order list already holds only this seller's items, and the
 * customer's email is not shown (name, phone and address are enough to ship).
 */
const OrderDetails = ({ order, viewer = 'vendor' }) => {
  if (!order) return null;
  const items = Array.isArray(order.orderItems) && order.orderItems.length ? order.orderItems : order.items || [];
  const address = order.shippingAddress || {};
  const fullAddress = [address.address, address.town, address.city, address.postalCode, address.country]
    .filter(Boolean)
    .join(', ');
  const email = viewer === 'admin' ? order.customerEmail || order.user?.email : '';

  return (
    <div className="space-y-3">
      <div className="admin-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-wide text-slate-400">Order</p>
            <h2 className="text-lg font-semibold">#{order.id}</h2>
            <p className="text-xs text-slate-500">Placed on {order.createdAt}</p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <StatusBadge order={order} />
            <span className="text-[11px] text-slate-500">{paymentLabel(order)}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="admin-card p-4 space-y-1.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">Customer</h3>
          <Row label="Name">{order.customer}</Row>
          <Row label="Phone">{order.phone || address.phone}</Row>
          <Row label="Email">{email}</Row>
          <Row label="Account">{order.guest ? 'Guest checkout' : 'Registered customer'}</Row>
        </div>
        <div className="admin-card p-4 space-y-1.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">Delivery address</h3>
          {fullAddress ? (
            <>
              <p className="text-xs text-slate-800 break-words">{fullAddress}</p>
              <a
                href={`https://maps.google.com/?q=${encodeURIComponent(fullAddress)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] text-blue-600 hover:underline"
              >
                Open in Maps
              </a>
            </>
          ) : (
            <p className="text-xs text-slate-400">No address on this order.</p>
          )}
        </div>
      </div>

      <div className="admin-card overflow-x-auto">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Price</th>
              <th>Qty</th>
              <th className="text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, idx) => {
              const qty = Number(item.qty) || 0;
              const amount = item.lineTotal != null ? item.lineTotal : item.amount != null ? item.amount : (Number(item.price) || 0) * qty;
              return (
                <tr key={item._id || `${item.name}-${idx}`}>
                  <td>
                    <div className="flex items-center gap-2 min-w-[160px]">
                      {item.image ? (
                        <img src={item.image} alt={item.name} className="w-10 h-10 rounded-md object-cover border border-slate-200" />
                      ) : null}
                      <span className="text-xs font-medium text-slate-800">{item.name}</span>
                    </div>
                  </td>
                  <td className="text-xs">{item.price != null ? money(item.price) : '—'}</td>
                  <td className="text-xs">{qty}</td>
                  <td className="text-xs text-right font-semibold">{money(amount)}</td>
                </tr>
              );
            })}
            {!items.length && (
              <tr>
                <td colSpan={4} className="text-xs text-slate-400">No items.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="admin-card p-4 space-y-1.5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">Amount</h3>
        {viewer === 'vendor' ? (
          <>
            <Row label="Your items">{money(order.vendorAmount ?? items.reduce((s, i) => s + (Number(i.lineTotal) || 0), 0))}</Row>
            <Row label="Order total">{`${money(order.total)} (whole order, incl. shipping and tax)`}</Row>
          </>
        ) : (
          <>
            <Row label="Sub total">{money(order.subTotal)}</Row>
            {Number(order.discount) > 0 ? <Row label="Discount">{`− ${money(order.discount)}`}</Row> : null}
            <Row label="Shipping">{money(order.shippingFee)}</Row>
            <Row label="Tax">{money(order.tax)}</Row>
            <Row label="Total">{money(order.total)}</Row>
            <Row label="Paid">{money(order.paidAmount)}</Row>
          </>
        )}
        {order.note ? <Row label="Order note">{order.note}</Row> : null}
      </div>
    </div>
  );
};

export default OrderDetails;
