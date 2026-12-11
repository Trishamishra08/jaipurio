import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import OrderDualTrack from '../shared/OrderDualTrack';
import OrderDetails, { StatusBadge, isAwaitingApproval, money, paymentLabel } from '../shared/OrderDetails';
import VendorPage from './VendorPage';
import api from '../../utils/api';
import { shortId } from '../../utils/shortId';
import { FiCheck, FiChevronRight, FiPhone, FiMapPin, FiFileText } from 'react-icons/fi';
import ThumbImg from '../shared/ThumbImg';

const FILTERS = [
  ['all', 'All'],
  ['waiting', 'Waiting for approval'],
  ['active', 'In progress'],
  ['done', 'Completed'],
];
const matchesFilter = (order, f) => {
  if (f === 'waiting') return isAwaitingApproval(order);
  if (f === 'done') return ['Completed', 'Delivered', 'Cancelled', 'Returned'].includes(order.orderStatus);
  if (f === 'active') return !isAwaitingApproval(order) && !matchesFilter(order, 'done');
  return true;
};

/** All orders with this seller's items. Open one for the full order and its shipping steps. */
const VendorOrders = () => {
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('order') || '';
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');
  const [filter, setFilter] = useState('all');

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
    // New orders show up without a reload: on a push, after an accept elsewhere, every minute.
    const onChange = () => load();
    window.addEventListener('jaipurio:notification', onChange);
    window.addEventListener('jaipurio:vendor-orders-refresh', onChange);
    const timer = setInterval(load, 60000);
    return () => {
      window.removeEventListener('jaipurio:notification', onChange);
      window.removeEventListener('jaipurio:vendor-orders-refresh', onChange);
      clearInterval(timer);
    };
  }, [load]);

  // Accept straight from Orders (it used to send the seller to another page to do it).
  const accept = async (order) => {
    if (!window.confirm(`Accept order #${order.id}? You will pack and ship it, and the customer is told it is being prepared.`)) return;
    setBusyId(String(order._id));
    setError('');
    setNotice('');
    try {
      await api.put(`/orders/${order._id}/accept`);
      setNotice(`Order #${order.id} accepted. It is now "Processing": create the shipment when it is packed.`);
      window.dispatchEvent(new Event('jaipurio:vendor-orders-refresh')); // badge + dashboard recount
      await load();
    } catch (err) {
      setError(err.parsedMessage || err.message || 'Could not accept the order.');
    } finally {
      setBusyId('');
    }
  };

  const selected = selectedId ? orders.find((o) => String(o._id) === selectedId || String(o.id) === selectedId) : null;
  const errorBox = (
    <>
      {notice && <div className="mb-3 px-3 py-2 rounded-md bg-emerald-50 text-emerald-700 text-xs font-medium border border-emerald-200">{notice}</div>}
      {error && <div className="mb-3 px-3 py-2 rounded-md bg-rose-50 text-rose-700 text-xs font-medium border border-rose-200">{error}</div>}
    </>
  );
  const acceptButton = (order, label = 'Accept order') => (
    <button
      type="button"
      disabled={busyId === String(order._id)}
      onClick={(e) => {
        e.stopPropagation();
        accept(order);
      }}
      className="admin-btn-primary inline-flex items-center gap-1 disabled:opacity-60"
    >
      <FiCheck size={13} /> {busyId === String(order._id) ? 'Accepting…' : label}
    </button>
  );

  if (selectedId) {
    return (
      <VendorPage
        title={selected ? `Order #${selected.id}` : 'Order'}
        extra={
          <div className="flex gap-2">
            {selected && !isAwaitingApproval(selected) ? (
              <Link to={`/vendor/orders/${selected._id}/invoice`} className="admin-btn-light inline-flex items-center gap-1">
                <FiFileText size={13} /> Invoice
              </Link>
            ) : null}
            <button type="button" className="admin-btn-light" onClick={() => setParams({})}>Back to orders</button>
          </div>
        }
      >
        {errorBox}
        {loading ? (
          <p className="text-xs text-slate-400">Loading order…</p>
        ) : !selected ? (
          <p className="text-xs text-slate-500">This order was not found among your orders.</p>
        ) : (
          <div className="space-y-3">
            {isAwaitingApproval(selected) && (
              <div className="admin-card p-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700 border-amber-200 bg-amber-50/40">
                <span>This order is waiting for your approval.</span>
                {acceptButton(selected)}
              </div>
            )}
            <OrderDetails order={selected} viewer="vendor" />
            {!isAwaitingApproval(selected) && <OrderDualTrack orderId={selected._id} role="vendor" orders={orders} onChanged={load} />}
          </div>
        )}
      </VendorPage>
    );
  }

  const shown = orders.filter((o) => matchesFilter(o, filter));
  const waitingCount = orders.filter(isAwaitingApproval).length;

  // Cards, not a table: a table did not scroll on phones and hid most of each order (QA, 10 Dec 2026).
  return (
    <VendorPage title="Orders" hint="Every order with your products. Accept new ones here; open one for the full order and shipping.">
      {errorBox}
      <div className="flex gap-1.5 overflow-x-auto scrollbar-none pb-2 mb-1">
        {FILTERS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`shrink-0 px-3 py-1.5 rounded-full text-[12px] font-semibold border ${
              filter === key ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200'
            }`}
          >
            {label}
            {key === 'waiting' && waitingCount > 0 ? ` (${waitingCount})` : ''}
          </button>
        ))}
      </div>

      {loading && !orders.length ? (
        <p className="text-xs text-slate-400 mt-3">Loading orders…</p>
      ) : !shown.length ? (
        <div className="admin-card p-6 text-center text-xs text-slate-500">
          {orders.length ? 'No orders in this list.' : 'No orders yet.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {shown.map((order) => {
            const items = order.orderItems || [];
            const pieces = items.reduce((n, i) => n + (Number(i.qty) || 0), 0);
            const address = order.shippingAddress || {};
            const place = [address.city, address.postalCode].filter(Boolean).join(' ');
            const phone = order.phone || address.phone;
            const waiting = isAwaitingApproval(order);
            return (
              <div
                key={order._id}
                className={`admin-card p-3.5 flex flex-col gap-2.5 ${waiting ? 'border-amber-200 bg-amber-50/30' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-800">#{shortId(order.id)}</p>
                    <p className="text-[11px] text-slate-400">{order.createdAt}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <StatusBadge order={order} />
                    <span className="text-[11px] text-slate-500 text-right">{paymentLabel(order)}</span>
                  </div>
                </div>

                <div className="text-xs text-slate-700 space-y-1">
                  <p className="font-semibold">{order.customer || 'Customer'}</p>
                  {phone && (
                    <p className="flex items-center gap-1.5 text-slate-600">
                      <FiPhone size={12} className="shrink-0" />
                      <a href={`tel:${phone}`} className="hover:underline">{phone}</a>
                    </p>
                  )}
                  {place && (
                    <p className="flex items-center gap-1.5 text-slate-600">
                      <FiMapPin size={12} className="shrink-0" />
                      {place}
                    </p>
                  )}
                </div>

                <ul className="divide-y divide-slate-100 border border-slate-100 rounded-lg">
                  {items.map((item, idx) => (
                    <li key={item._id || idx} className="flex items-center gap-2.5 p-2">
                      {item.image ? (
                        <ThumbImg src={item.image} alt={item.name} className="w-11 h-11 rounded-md object-contain bg-white border border-slate-100 shrink-0" />
                      ) : null}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-slate-800 line-clamp-2">{item.name}</p>
                        <p className="text-[11px] text-slate-500">
                          Qty {Number(item.qty) || 0} × {money(item.price)}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-slate-800 shrink-0">{money(item.lineTotal)}</span>
                    </li>
                  ))}
                  {!items.length && <li className="p-2 text-xs text-slate-400">No items</li>}
                </ul>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-600">
                    {pieces} item{pieces === 1 ? '' : 's'} · Your total <strong className="text-slate-800">{money(order.vendorAmount)}</strong>
                  </span>
                  <span className="text-slate-500">Shipment: {order.shipment?.status || 'Not created'}</span>
                </div>

                <div className="flex flex-wrap justify-end gap-2 pt-0.5">
                  <button
                    type="button"
                    className="admin-btn-light inline-flex items-center gap-1"
                    onClick={() => setParams({ order: String(order._id) })}
                  >
                    Details <FiChevronRight size={13} />
                  </button>
                  {waiting && acceptButton(order, 'Accept')}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </VendorPage>
  );
};

export default VendorOrders;
