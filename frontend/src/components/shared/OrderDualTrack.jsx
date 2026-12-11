import React, { useEffect, useState } from 'react';
import { FiCheck } from 'react-icons/fi';
import { acceptOrder, setOrderStatus, setShipmentStatus, completeOrder } from '../../utils/marketplaceApi';
import { isAwaitingApproval } from './OrderDetails';

const ORDER_STEPS = ['Order Placed', 'Payment Confirmed', 'Vendor Accepts', 'Processing', 'Completed'];
const SHIP_STEPS = ['Not created', 'Processing', 'Dispatched', 'Delivered'];

/** Read-only progress: the steps are not buttons (QA 11 Dec 2026). Changes go through the action buttons. */
const Steps = ({ title, steps, current }) => {
  const at = steps.indexOf(current);
  return (
    <div className="admin-card p-4">
      <h3 className="text-sm font-semibold mb-3">{title}</h3>
      <ol className="space-y-2">
        {steps.map((step, index) => {
          const done = at > index;
          const active = at === index;
          return (
            <li
              key={step}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm border ${
                active ? 'bg-[#f8eee6] border-[#f0dccb] font-semibold' : done ? 'bg-[#e8f4ee] border-[#d5eadc]' : 'bg-white border-slate-200 text-slate-500'
              }`}
            >
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] shrink-0 ${done || active ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-500'}`}>
                {done ? <FiCheck size={11} /> : index + 1}
              </span>
              {step}
            </li>
          );
        })}
      </ol>
    </div>
  );
};

const matchOrder = (item, orderId) =>
  String(item.id) === String(orderId) || String(item._id) === String(orderId) || item.orderNumber === orderId;

/**
 * Order status and shipment status of one order, with one button for the next step
 * (accept → dispatched → delivered → completed). Every change is saved on the server first;
 * if the server refuses, the reason is shown and nothing changes on screen.
 */
const OrderDualTrack = ({ orderId, role = 'admin', orders: incoming = [], onChanged }) => {
  const [orders, setOrders] = useState(incoming);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => setOrders(incoming), [incoming]);

  const order = orders.find((item) => matchOrder(item, orderId));
  const [orderNote, setOrderNote] = useState(order?.note || '');
  const [shipNote, setShipNote] = useState(order?.shipment?.note || '');
  useEffect(() => {
    setOrderNote(order?.note || '');
    setShipNote(order?.shipment?.note || '');
  }, [order?._id, order?.note, order?.shipment?.note]);

  if (!order) return <p className="text-sm text-slate-500">This order was not found.</p>;

  const apply = async (fn, done) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const saved = await fn(order);
      // Keep this list's own items (a seller sees only theirs); take the new status from the server.
      const patch = saved
        ? { orderStatus: saved.orderStatus, paymentStatus: saved.paymentStatus, shipment: saved.shipment, note: saved.note }
        : {};
      setOrders((prev) => prev.map((item) => (matchOrder(item, order._id) ? { ...item, ...patch } : item)));
      if (done) setNotice(done);
      await onChanged?.();
    } catch (err) {
      setError(err?.parsedMessage || err?.message || 'The change was not saved.');
    } finally {
      setBusy(false);
    }
  };

  const awaiting = isAwaitingApproval(order);
  const ship = order.shipment?.status || 'Not created';
  const completed = order.orderStatus === 'Completed';

  const accept = () => apply((o) => acceptOrder(o), 'Order accepted: the customer is told it is being prepared.');
  const dispatch = () => apply((o) => setShipmentStatus(o, 'Dispatched'), 'Marked as dispatched: the customer is told it is on its way.');
  const deliver = () => apply((o) => setShipmentStatus(o, 'Delivered'), 'Marked as delivered.');
  const complete = () => {
    if (!window.confirm('Mark this order as completed? The 7-day return window starts now.')) return;
    apply((o) => completeOrder(o), 'Order completed.');
  };

  // The one next step for this order.
  let next = null;
  if (awaiting) next = { label: 'Accept order', run: accept, primary: true };
  else if (order.orderStatus === 'Order Placed') next = null; // online payment not finished
  else if (!completed && (ship === 'Processing' || ship === 'Not created')) next = { label: 'Mark as dispatched', run: dispatch, primary: true };
  else if (!completed && ship === 'Dispatched') next = { label: 'Mark as delivered', run: deliver, primary: true };
  else if (!completed && ship === 'Delivered') next = { label: 'Mark as completed', run: complete, primary: true };

  return (
    <div className="space-y-3">
      {error && <div className="px-3 py-2 rounded-md bg-rose-50 text-rose-700 text-xs font-medium border border-rose-200">{error}</div>}
      {notice && <div className="px-3 py-2 rounded-md bg-emerald-50 text-emerald-700 text-xs font-medium border border-emerald-200">{notice}</div>}

      <div className="admin-card p-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-600">
          {completed
            ? 'This order is completed.'
            : awaiting
              ? 'Next: accept the order, then pack it.'
              : next
                ? `Next: ${next.label.toLowerCase()}.`
                : 'Waiting for the customer to finish payment.'}
        </p>
        {next ? (
          <button type="button" className={next.primary ? 'admin-btn-primary' : 'admin-btn-light'} disabled={busy} onClick={next.run}>
            {busy ? 'Saving…' : next.label}
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <Steps title="ORDER STATUS" steps={ORDER_STEPS} current={order.orderStatus} />
        <Steps title="SHIPMENT STATUS" steps={SHIP_STEPS} current={ship} />
      </div>

      <div className="admin-card p-4 space-y-3">
        <label className="admin-field">
          <span>Order note</span>
          <textarea rows={2} value={orderNote} onChange={(e) => setOrderNote(e.target.value)} />
        </label>
        <label className="admin-field">
          <span>Shipment note</span>
          <textarea rows={2} value={shipNote} onChange={(e) => setShipNote(e.target.value)} disabled={awaiting} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="admin-btn-light"
            disabled={busy}
            onClick={() =>
              apply(async (o) => {
                const saved = await setOrderStatus(o, o.orderStatus, { note: orderNote });
                if (!awaiting && o.shipment?.status) return setShipmentStatus(saved?.orderStatus ? saved : o, o.shipment.status, { note: shipNote });
                return saved;
              }, 'Notes saved.')
            }
          >
            Save notes
          </button>
        </div>
        {role === 'vendor' && awaiting ? (
          <p className="text-[11px] text-slate-500">Accept the order first; shipping steps open after that.</p>
        ) : null}
      </div>
    </div>
  );
};

export default OrderDualTrack;
