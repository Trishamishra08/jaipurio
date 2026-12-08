import React, { useEffect, useState } from 'react';
import { acceptOrder, setOrderStatus, setShipmentStatus, completeOrder } from '../../utils/marketplaceApi';
import { isAwaitingApproval } from './OrderDetails';

const ORDER_STEPS = ['Order Placed', 'Payment Confirmed', 'Vendor Accepts', 'Processing', 'Completed'];
const SHIP_STEPS = ['Not created', 'Processing', 'Dispatched', 'Delivered'];

const Track = ({ title, steps, current, onChange, disabledSteps = [], busy }) => (
  <div className="admin-card p-4">
    <h3 className="text-sm font-semibold mb-3">{title}</h3>
    <ol className="space-y-2">
      {steps.map((step, index) => {
        const active = current === step;
        const reached = steps.indexOf(current) >= index;
        return (
          <li key={step}>
            <button
              type="button"
              disabled={busy || disabledSteps.includes(step)}
              onClick={() => onChange(step)}
              className={`w-full text-left px-3 py-2 rounded-lg text-sm border disabled:opacity-60 ${
                active ? 'bg-[#f8eee6] border-[#f0dccb] font-semibold' : reached ? 'bg-[#e8f4ee] border-[#d5eadc]' : 'bg-white border-slate-200'
              }`}
            >
              {index + 1}. {step}
            </button>
          </li>
        );
      })}
    </ol>
  </div>
);

const matchOrder = (item, orderId) =>
  String(item.id) === String(orderId) || String(item._id) === String(orderId) || item.orderNumber === orderId;

/**
 * Order status and shipment status of one order. Every change is saved on the server first;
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
  const accept = () => apply((o) => acceptOrder(o), 'Order accepted: shipment record created.');
  const markCompleted = () => apply((o) => completeOrder(o), 'Order marked as completed.');

  return (
    <div className="space-y-3">
      {error && <div className="px-3 py-2 rounded-md bg-rose-50 text-rose-700 text-xs font-medium border border-rose-200">{error}</div>}
      {notice && <div className="px-3 py-2 rounded-md bg-emerald-50 text-emerald-700 text-xs font-medium border border-emerald-200">{notice}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <Track
          title="ORDER STATUS"
          steps={ORDER_STEPS}
          current={order.orderStatus}
          busy={busy}
          disabledSteps={awaiting ? ['Processing', 'Completed'] : ['Order Placed', 'Payment Confirmed', 'Vendor Accepts']}
          onChange={(step) => {
            if (step === 'Vendor Accepts') accept();
            else if (step === 'Completed') markCompleted();
            else apply((o) => setOrderStatus(o, step), 'Order status saved.');
          }}
        />
        <Track
          title="SHIPMENT STATUS"
          steps={SHIP_STEPS}
          current={order.shipment?.status || 'Not created'}
          busy={busy}
          disabledSteps={awaiting ? SHIP_STEPS : ['Not created']}
          onChange={(step) => apply((o) => setShipmentStatus(o, step), 'Shipment status saved.')}
        />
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
          {awaiting && (
            <button type="button" className="admin-btn-primary" disabled={busy} onClick={accept}>Accept & create shipment</button>
          )}
          <button
            type="button"
            className="admin-btn-light"
            disabled={busy}
            onClick={() =>
              apply(async (o) => {
                const saved = await setOrderStatus(o, o.orderStatus, { note: orderNote });
                if (!awaiting) return setShipmentStatus(saved?.orderStatus ? saved : o, o.shipment?.status || 'Processing', { note: shipNote });
                return saved;
              }, 'Notes saved.')
            }
          >
            Save notes
          </button>
          {!awaiting && (
            <>
              <button type="button" className="admin-btn-light" disabled={busy} onClick={() => apply((o) => setShipmentStatus(o, 'Dispatched', { method: 'Dispatched' }), 'Marked as dispatched.')}>
                Mark as dispatched
              </button>
              <button type="button" className="admin-btn-primary" disabled={busy} onClick={markCompleted}>Mark as completed</button>
            </>
          )}
        </div>
        {role === 'vendor' && awaiting ? (
          <p className="text-[11px] text-slate-500">Accept the order first; shipping steps open after that.</p>
        ) : null}
      </div>
    </div>
  );
};

export default OrderDualTrack;
