import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiCheck, FiChevronRight } from 'react-icons/fi';
import EcommerceLayout from './EcommerceLayout';
import { fetchAdminOrders, acceptOrder } from '../../../utils/orderApi';
import { isAwaitingApproval, money, paymentLabel } from '../../shared/OrderDetails';
import { shortId } from '../../../utils/shortId';

const refreshAdminBadges = () => window.dispatchEvent(new Event('jaipurio:admin-badges-refresh'));

/**
 * Admin "Order approval": every order waiting to be accepted (paid online, or Cash on
 * Delivery), oldest first. Opening one shows the full order page; Accept moves it to
 * Processing, creates the shipment record and tells the customer.
 */
const AdminOrderApproval = () => {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const rows = await fetchAdminOrders();
      setOrders(rows.filter(isAwaitingApproval).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))));
    } catch (err) {
      setError(err.parsedMessage || err.message || 'Could not load orders.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const onPush = () => load();
    window.addEventListener('jaipurio:notification', onPush);
    const timer = setInterval(load, 60000);
    return () => {
      window.removeEventListener('jaipurio:notification', onPush);
      clearInterval(timer);
    };
  }, [load]);

  const accept = async (order) => {
    if (!window.confirm(`Accept order #${order.id}? It moves to Processing and the customer is told.`)) return;
    setBusyId(String(order._id));
    setError('');
    setNotice('');
    try {
      await acceptOrder(order._id);
      setNotice(`Order #${order.id} accepted.`);
      refreshAdminBadges();
      await load();
    } catch (err) {
      setError(err.parsedMessage || err.message || 'Could not accept the order.');
    } finally {
      setBusyId('');
    }
  };

  const sellers = (order) => {
    const names = (order.orderItems || [])
      .map((i) => i.vendor?.storeName || i.vendor?.fullName || (i.admin ? 'Jaipurio' : ''))
      .filter(Boolean);
    return [...new Set(names)].join(', ') || 'Jaipurio';
  };

  return (
    <EcommerceLayout breadcrumb={['ORDERS', 'ORDER APPROVAL']}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <p className="text-xs text-slate-500">
          Orders waiting to be accepted (paid online, or Cash on Delivery), oldest first. Open one to see the full order.
        </p>
        <button type="button" onClick={load} className="text-xs border border-slate-300 rounded-md px-3 py-1.5 bg-white hover:bg-slate-50">
          Reload
        </button>
      </div>
      {notice && <div className="mb-3 px-3 py-2 rounded-md bg-emerald-50 text-emerald-700 text-xs font-medium border border-emerald-200">{notice}</div>}
      {error && <div className="mb-3 px-3 py-2 rounded-md bg-rose-50 text-rose-700 text-xs font-medium border border-rose-200">{error}</div>}
      {loading ? (
        <p className="text-xs text-slate-400">Loading orders…</p>
      ) : !orders.length ? (
        <div className="bg-white border border-slate-200 rounded-md p-6 text-center text-xs text-slate-500">No orders are waiting for approval.</div>
      ) : (
        <div className="space-y-2.5">
          {orders.map((order) => {
            const items = order.orderItems || [];
            const count = items.reduce((n, i) => n + (Number(i.qty) || 0), 0);
            return (
              <div key={order._id} className="bg-white border border-slate-200 rounded-md p-3 sm:p-4 flex flex-wrap items-center gap-3">
                <Link to={`/admin/ecommerce/orders/edit/${order._id}`} className="flex-1 min-w-[220px]">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-blue-700">#{shortId(order.id)}</span>
                    <span className="text-[11px] text-slate-400">{order.createdAt}</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5 line-clamp-1">
                    {items.map((i) => `${i.name} × ${i.qty}`).join(', ') || 'No items'}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {count} item{count === 1 ? '' : 's'} · {money(order.total)} · {paymentLabel(order)} · {order.customer} · Seller: {sellers(order)}
                  </p>
                </Link>
                <div className="flex items-center gap-2 shrink-0">
                  <Link
                    to={`/admin/ecommerce/orders/edit/${order._id}`}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded-md border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    View details <FiChevronRight size={13} />
                  </Link>
                  <button
                    type="button"
                    disabled={busyId === String(order._id)}
                    onClick={() => accept(order)}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-60"
                  >
                    <FiCheck size={13} /> {busyId === String(order._id) ? 'Accepting…' : 'Accept'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </EcommerceLayout>
  );
};

export default AdminOrderApproval;
