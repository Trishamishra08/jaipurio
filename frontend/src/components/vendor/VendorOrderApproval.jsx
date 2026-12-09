import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FiCheck, FiChevronRight } from 'react-icons/fi';
import VendorPage from './VendorPage';
import api from '../../utils/api';
import OrderDetails, { isAwaitingApproval, money, paymentLabel } from '../shared/OrderDetails';
import { shortId } from '../../utils/shortId';

/** Tell the sidebar badge to recount. */
export const refreshVendorOrderBadge = () => window.dispatchEvent(new Event('jaipurio:vendor-orders-refresh'));

/**
 * Seller "Order approval": new orders with this seller's items that wait to be accepted
 * (paid online, or Cash on Delivery). Opening one shows the whole order; Accept moves it
 * to Processing, creates the shipment record and tells the customer.
 * A notification link opens an order directly with ?order=<id>.
 */
const VendorOrderApproval = () => {
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('order') || '';
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api.get('/orders/vendor');
      setOrders(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (err) {
      setError(err.parsedMessage || err.message || 'Could not load orders.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    // A new-order notification arriving while this page is open refreshes it.
    const onPush = () => load();
    window.addEventListener('jaipurio:notification', onPush);
    const timer = setInterval(load, 60000);
    return () => {
      window.removeEventListener('jaipurio:notification', onPush);
      clearInterval(timer);
    };
  }, [load]);

  const waiting = orders.filter(isAwaitingApproval).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const selected = selectedId ? orders.find((o) => String(o._id) === selectedId || String(o.id) === selectedId) : null;

  const open = (order) => setParams(order ? { order: String(order._id) } : {});

  const accept = async (order) => {
    if (!window.confirm(`Accept order #${order.id}? You will pack and ship it, and the customer is told it is being prepared.`)) return;
    setBusyId(String(order._id));
    setError('');
    setNotice('');
    try {
      await api.put(`/orders/${order._id}/accept`);
      setNotice(`Order #${order.id} accepted. It is now in Orders as "Processing".`);
      refreshVendorOrderBadge();
      await load();
    } catch (err) {
      setError(err.parsedMessage || err.message || 'Could not accept the order.');
    } finally {
      setBusyId('');
    }
  };

  const messages = (
    <>
      {notice && <div className="mb-3 px-3 py-2 rounded-md bg-emerald-50 text-emerald-700 text-xs font-medium border border-emerald-200">{notice}</div>}
      {error && <div className="mb-3 px-3 py-2 rounded-md bg-rose-50 text-rose-700 text-xs font-medium border border-rose-200">{error}</div>}
    </>
  );

  if (selectedId) {
    return (
      <VendorPage
        title={selected ? `Order #${selected.id}` : 'Order'}
        extra={<button type="button" className="admin-btn-light" onClick={() => open(null)}>Back to order approval</button>}
      >
        {messages}
        {loading ? (
          <p className="text-xs text-slate-400">Loading order…</p>
        ) : !selected ? (
          <p className="text-xs text-slate-500">This order was not found among your orders.</p>
        ) : (
          <>
            {isAwaitingApproval(selected) ? (
              <div className="admin-card p-4 mb-3 flex flex-wrap items-center justify-between gap-3 border-amber-200 bg-amber-50/40">
                <p className="text-xs text-slate-700">This order is waiting for your approval.</p>
                <button
                  type="button"
                  disabled={busyId === String(selected._id)}
                  onClick={() => accept(selected)}
                  className="admin-btn-primary inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <FiCheck size={14} /> {busyId === String(selected._id) ? 'Accepting…' : 'Accept order'}
                </button>
              </div>
            ) : (
              <div className="admin-card p-3 mb-3 text-xs text-slate-600">
                Already handled: this order is <strong>{selected.orderStatus}</strong>. Manage shipping in Orders.
              </div>
            )}
            <OrderDetails order={selected} viewer="vendor" />
          </>
        )}
      </VendorPage>
    );
  }

  return (
    <VendorPage
      title="Order approval"
      hint="New orders for your products. Open one to see everything about it, then accept it to start packing."
      extra={<button type="button" className="admin-btn-light" onClick={load}>Reload</button>}
    >
      {messages}
      {loading ? (
        <p className="text-xs text-slate-400">Loading orders…</p>
      ) : !waiting.length ? (
        <div className="admin-card p-6 text-center text-xs text-slate-500">No orders are waiting for approval.</div>
      ) : (
        <div className="space-y-2.5">
          {waiting.map((order) => {
            const items = order.orderItems || [];
            const count = items.reduce((n, i) => n + (Number(i.qty) || 0), 0);
            return (
              <div key={order._id} className="admin-card p-3 sm:p-4 flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => open(order)} className="flex-1 min-w-[200px] text-left">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-800">#{shortId(order.id)}</span>
                    <span className="text-[11px] text-slate-400">{order.createdAt}</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5 line-clamp-1">
                    {items.map((i) => `${i.name} × ${i.qty}`).join(', ') || 'No items'}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {count} item{count === 1 ? '' : 's'} · {money(order.vendorAmount)} · {paymentLabel(order)} · {order.customer}
                  </p>
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  <button type="button" onClick={() => open(order)} className="admin-btn-light inline-flex items-center gap-1">
                    View details <FiChevronRight size={13} />
                  </button>
                  <button
                    type="button"
                    disabled={busyId === String(order._id)}
                    onClick={() => accept(order)}
                    className="admin-btn-primary inline-flex items-center gap-1 disabled:opacity-60"
                  >
                    <FiCheck size={13} /> {busyId === String(order._id) ? 'Accepting…' : 'Accept'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </VendorPage>
  );
};

export default VendorOrderApproval;
