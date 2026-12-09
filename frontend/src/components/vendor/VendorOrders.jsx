import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import OrderDualTrack from '../shared/OrderDualTrack';
import OrderDetails, { StatusBadge, isAwaitingApproval, money, paymentLabel } from '../shared/OrderDetails';
import VendorPage from './VendorPage';
import api from '../../utils/api';
import { shortId } from '../../utils/shortId';

/** All orders with this seller's items. Open one for the full order and its shipping steps. */
const VendorOrders = () => {
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('order') || '';
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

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
  }, [load]);

  const selected = selectedId ? orders.find((o) => String(o._id) === selectedId || String(o.id) === selectedId) : null;
  const errorBox = error ? (
    <div className="mb-3 px-3 py-2 rounded-md bg-rose-50 text-rose-700 text-xs font-medium border border-rose-200">{error}</div>
  ) : null;

  if (selectedId) {
    return (
      <VendorPage
        title={selected ? `Order #${selected.id}` : 'Order'}
        extra={<button type="button" className="admin-btn-light" onClick={() => setParams({})}>Back to orders</button>}
      >
        {errorBox}
        {loading ? (
          <p className="text-xs text-slate-400">Loading order…</p>
        ) : !selected ? (
          <p className="text-xs text-slate-500">This order was not found among your orders.</p>
        ) : (
          <div className="space-y-3">
            {isAwaitingApproval(selected) && (
              <div className="admin-card p-3 text-xs text-slate-700 border-amber-200 bg-amber-50/40">
                Waiting for your approval.{' '}
                <Link to={`/vendor/order-approval?order=${selected._id}`} className="text-blue-600 font-semibold hover:underline">
                  Accept it in Order approval
                </Link>
              </div>
            )}
            <OrderDetails order={selected} viewer="vendor" />
            {!isAwaitingApproval(selected) && <OrderDualTrack orderId={selected._id} role="vendor" orders={orders} onChanged={load} />}
          </div>
        )}
      </VendorPage>
    );
  }

  return (
    <VendorPage title="Orders" hint="Every order with your products. Open one to see the full order and update shipping.">
      {errorBox}
      <div className="admin-card overflow-x-auto">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Order</th>
              <th>Date</th>
              <th>Customer</th>
              <th>Payment</th>
              <th>Status</th>
              <th>Shipment</th>
              <th>Your items</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {orders.map((order) => (
              <tr key={order._id} className="cursor-pointer" onClick={() => setParams({ order: String(order._id) })}>
                <td className="font-semibold">#{shortId(order.id)}</td>
                <td className="text-xs">{order.createdAt}</td>
                <td className="text-xs">{order.customer}</td>
                <td className="text-xs">{paymentLabel(order)}</td>
                <td><StatusBadge order={order} /></td>
                <td className="text-xs">{order.shipment?.status || 'Not created'}</td>
                <td className="text-xs">{money(order.vendorAmount)}</td>
                <td className="text-right">
                  <button type="button" className="admin-btn-light" onClick={(e) => { e.stopPropagation(); setParams({ order: String(order._id) }); }}>
                    Open
                  </button>
                </td>
              </tr>
            ))}
            {!loading && !orders.length && (
              <tr>
                <td colSpan={8} className="text-center text-xs text-slate-400">No orders yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {loading && <p className="text-xs text-slate-400 mt-3">Loading orders…</p>}
    </VendorPage>
  );
};

export default VendorOrders;
