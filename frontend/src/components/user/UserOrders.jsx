import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, FileText, Package, RefreshCw, RotateCcw, Star, XCircle } from 'lucide-react';
import api from '../../utils/api';
import { useShop } from '../../context/ShopContext';
import { getCustomerToken } from '../../utils/customerAuth';
import { usePageSeo } from '../../utils/seo';

const STEPS = ['Placed', 'Confirmed', 'Processing', 'Shipped', 'Delivered'];

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

const formatDate = (d) => {
  const date = d ? new Date(d) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : '';
};

/** Where an order is in its journey, from the order, shipment and item statuses the shop and sellers update. */
const orderProgress = (order) => {
  const items = order.orderItems || [];
  if (items.length && items.every((it) => it.status === 'Cancelled')) return { cancelled: true, step: -1 };
  const ship = order.shipment?.status;
  const itemStatuses = items.map((it) => it.status);
  if (order.isDelivered || ship === 'Delivered' || order.orderStatus === 'Completed' || (itemStatuses.length && itemStatuses.every((s) => s === 'Delivered'))) {
    return { step: 4 };
  }
  if (ship === 'Dispatched' || itemStatuses.some((s) => s === 'Shipped' || s === 'Dispatched')) return { step: 3 };
  if (order.orderStatus === 'Processing' || ship === 'Processing' || itemStatuses.includes('Packed')) return { step: 2 };
  if (order.paymentStatus === 'Paid' || ['Payment Confirmed', 'Vendor Accepts'].includes(order.orderStatus)) return { step: 1 };
  return { step: 0 };
};

const ProgressBar = ({ step }) => (
  <div className="flex items-center">
    {STEPS.map((label, i) => (
      <React.Fragment key={label}>
        <div className="flex flex-col items-center shrink-0">
          <span className={`w-3 h-3 rounded-full border-2 ${i <= step ? 'bg-[#6F241D] border-[#6F241D]' : 'bg-white border-[#D9C6AE]'}`} />
          <span className={`mt-1 text-[9px] sm:text-[10px] font-semibold ${i <= step ? 'text-[#6F241D]' : 'text-[#A8977F]'}`}>{label}</span>
        </div>
        {i < STEPS.length - 1 && <span className={`flex-1 h-0.5 -mt-4 mx-0.5 ${i < step ? 'bg-[#6F241D]' : 'bg-[#E8D9C4]'}`} />}
      </React.Fragment>
    ))}
  </div>
);

/** Every amount of the order, as the server priced it (QA 11 Dec 2026: "show all the calculations"). */
const PriceBreakdown = ({ order }) => {
  const items = Number(order.itemsPrice || 0);
  const discount = Number(order.discountAmount || 0);
  const shipping = Number(order.shippingPrice || 0);
  const total = Number(order.totalPrice || 0);
  const other = Math.round((total - (items - discount + shipping)) * 100) / 100; // e.g. COD charge
  const row = (label, value, strong) => (
    <div className={`flex justify-between gap-3 ${strong ? 'font-bold text-[#2B1E1A] border-t border-[#E8D4B5] pt-1.5' : 'text-[#70452F]'}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
  return (
    <div className="bg-white rounded-xl border border-[#E8D4B5]/70 p-3 text-[12px] space-y-1">
      {row(`Items (${(order.orderItems || []).reduce((n, i) => n + Number(i.qty || 0), 0)})`, inr(items))}
      {discount > 0 && row(`Discount${order.couponCode ? ` (${order.couponCode})` : ''}`, `− ${inr(discount)}`)}
      {row('Delivery', shipping > 0 ? inr(shipping) : 'Free')}
      {other > 0.009 && row(order.paymentMethod === 'COD' ? 'Cash on delivery charge' : 'Other charges', inr(other))}
      {row('Total', inr(total), true)}
      {Number(order.taxPrice) > 0 && <p className="text-[10px] text-gray-500 text-right">Includes GST {inr(order.taxPrice)}{order.taxRate ? ` (${order.taxRate}%)` : ''}</p>}
      <p className="text-[11px] text-[#70452F] pt-1">
        Payment: {order.paymentMethod === 'COD' ? 'Cash on delivery' : 'Online'} · {order.paymentStatus || (order.isPaid ? 'Paid' : 'Unpaid')}
      </p>
    </div>
  );
};

/** Return or exchange a delivered order: choose items, say why. The seller reviews it. */
const ReturnForm = ({ order, onDone, onCancel }) => {
  const [kind, setKind] = useState('Refund');
  const [items, setItems] = useState(() => (order.orderItems || []).filter((i) => i.status !== 'Cancelled').map((i) => String(i._id)));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!items.length) return setError('Choose at least one item.');
    if (reason.trim().length < 5) return setError('Please tell us what is wrong (a few words).');
    setBusy(true);
    setError('');
    try {
      await api.post('/returns', { orderId: order._id, kind, items, reason: reason.trim() });
      onDone(kind);
    } catch (err) {
      setError(err.parsedMessage || err.response?.data?.message || err.message || 'Could not send the request.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="bg-white rounded-xl border border-[#E8D4B5] p-3 space-y-3 text-[12px]">
      <div className="flex gap-2">
        {[['Refund', 'Return for refund'], ['Replace', 'Exchange']].map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setKind(key)}
            className={`flex-1 py-2 rounded-full border text-[11px] font-bold ${kind === key ? 'bg-[#6F241D] text-white border-[#6F241D]' : 'bg-white text-[#6F241D] border-[#E8D4B5]'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="space-y-1.5">
        <p className="font-semibold text-[#2B1E1A]">Which item(s)?</p>
        {(order.orderItems || []).filter((i) => i.status !== 'Cancelled').map((i) => (
          <label key={i._id} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={items.includes(String(i._id))}
              onChange={(e) => setItems((prev) => (e.target.checked ? [...prev, String(i._id)] : prev.filter((x) => x !== String(i._id))))}
            />
            <span className="min-w-0 truncate">{i.name} × {i.qty}</span>
          </label>
        ))}
      </div>
      <label className="block">
        <span className="font-semibold text-[#2B1E1A]">What is wrong?</span>
        <textarea
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={kind === 'Replace' ? 'e.g. wrong size, damaged in transit' : 'e.g. damaged, not as shown'}
          className="mt-1 w-full border border-[#E8D4B5] rounded-lg p-2 text-[12px] focus:outline-none focus:border-[#6F241D]"
        />
      </label>
      <p className="text-[11px] text-gray-500">
        The seller reviews your request. {kind === 'Replace' ? 'Once they accept, send the item back and they ship a new one.' : 'Once they accept, send the item back; the refund follows their check.'} See our <Link to="/return-policy" className="underline">return policy</Link>.
      </p>
      {error && <p className="text-[11px] text-red-600">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="px-3 py-1.5 rounded-full border border-[#E8D4B5] text-[11px] font-bold text-[#6F241D]">Cancel</button>
        <button type="submit" disabled={busy} className="px-4 py-1.5 rounded-full bg-[#6F241D] text-white text-[11px] font-bold disabled:opacity-60">
          {busy ? 'Sending…' : 'Send request'}
        </button>
      </div>
    </form>
  );
};

const OrderCard = ({ order, returns = [], onChanged }) => {
  const [open, setOpen] = useState(false);
  const [returning, setReturning] = useState(false);
  const [sent, setSent] = useState('');
  const request = returns.find((r) => String(r.order?._id || r.order) === String(order._id) || r.orderId === order.orderNumber);
  const { cancelled, step } = orderProgress(order);
  const addr = order.shippingAddress || {};
  const address = [addr.address, addr.town, addr.city, addr.postalCode].filter(Boolean).join(', ');
  const paid = order.paymentStatus === 'Paid' || order.isPaid;

  return (
    <div className="bg-[#FCF8F2] border border-[#E8D4B5] rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-sm space-y-4">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full text-left flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[#E8D4B5]"
      >
        <div className="min-w-0">
          <span className="text-xs font-extrabold text-[#6F241D] block truncate">Order #{order.orderNumber || String(order._id).slice(-8).toUpperCase()}</span>
          <span className="text-[11px] text-gray-500">Placed on {formatDate(order.createdAt)}</span>
        </div>
        <div className="text-right">
          <span className="text-sm font-black text-[#6F241D] block">{inr(order.totalPrice)}</span>
          <span className={`text-[10px] font-bold ${paid ? 'text-[#2E7D32]' : 'text-[#A94E2C]'}`}>
            {order.paymentMethod === 'COD' && !paid ? 'Cash on delivery' : paid ? 'Paid' : order.paymentStatus || 'Unpaid'}
          </span>
          <span className="flex items-center justify-end gap-0.5 text-[10px] font-bold text-[#6F241D] mt-0.5">
            {open ? 'Hide details' : 'View details'} <ChevronDown size={12} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
          </span>
        </div>
      </button>

      {cancelled ? (
        <p className="inline-flex items-center gap-1.5 text-xs font-bold text-red-700 bg-red-50 border border-red-100 px-3 py-1.5 rounded-full">
          <XCircle size={14} /> Cancelled
        </p>
      ) : (
        <ProgressBar step={step} />
      )}

      <div className="space-y-2.5">
        {(order.orderItems || []).map((item, idx) => (
          <div key={item._id || idx} className="flex items-center gap-3 bg-white p-2.5 sm:p-3 rounded-xl border border-[#E8D4B5]/70">
            {item.image ? (
              <img src={item.image} alt={item.name} className="w-12 h-12 rounded-lg object-cover shrink-0 border border-[#EFE6D8]" />
            ) : (
              <span className="w-12 h-12 rounded-lg bg-[#F3E9DA] flex items-center justify-center shrink-0">
                <Package size={18} className="text-[#A94E2C]" />
              </span>
            )}
            <div className="flex-1 min-w-0">
              <h4 className="text-xs font-bold text-[#2B1E1A] line-clamp-2 leading-snug">{item.name}</h4>
              <p className="text-[10px] text-gray-500 mt-0.5">
                Qty {item.qty} · {inr(item.price)}
                {item.status && item.status !== 'Processing' ? ` · ${item.status}` : ''}
              </p>
            </div>
            <span className="text-xs font-bold text-[#6F241D] shrink-0">{inr(item.lineTotal ?? item.price * item.qty)}</span>
          </div>
        ))}
      </div>

      {open && <PriceBreakdown order={order} />}

      {request || sent ? (
        <p className="text-[11px] font-semibold text-[#6F241D] bg-white border border-[#E8D4B5] rounded-xl px-3 py-2">
          {request
            ? `${request.kind === 'Replace' ? 'Exchange' : 'Return'} request ${request.id || ''}: ${request.status}`
            : `${sent === 'Replace' ? 'Exchange' : 'Return'} request sent. The seller will review it.`}
        </p>
      ) : null}
      {returning && (
        <ReturnForm
          order={order}
          onCancel={() => setReturning(false)}
          onDone={(kind) => {
            setReturning(false);
            setSent(kind);
            onChanged?.();
          }}
        />
      )}

      <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
        <div className="text-[11px] text-[#70452F] min-w-0 flex-1">
          {address && (
            <>
              <span className="font-semibold text-gray-500 block text-[10px] uppercase">Delivering to</span>
              <p className="mt-0.5 break-words">
                {order.customerName ? `${order.customerName}, ` : ''}
                {address}
              </p>
            </>
          )}
          {order.shipment?.number && <p className="mt-1 text-[10px] text-gray-500">Tracking no. {order.shipment.number}</p>}
        </div>
        <div className="flex flex-wrap gap-2 justify-end">
          <Link to={`/orders/${order._id}/invoice`} className="inline-flex items-center gap-1 text-[11px] font-bold text-[#6F241D] border border-[#6F241D]/30 rounded-full px-3 py-1.5 hover:bg-white">
            <FileText size={12} /> Invoice
          </Link>
          {step === 4 && !request && !sent && !returning && (
            <button type="button" onClick={() => setReturning(true)} className="inline-flex items-center gap-1 text-[11px] font-bold text-[#6F241D] border border-[#6F241D]/30 rounded-full px-3 py-1.5 hover:bg-white">
              <RotateCcw size={12} /> Return / Exchange
            </button>
          )}
          {step === 4 && (
            <Link to="/reviews" className="inline-flex items-center gap-1 text-[11px] font-bold text-[#6F241D] border border-[#6F241D]/30 rounded-full px-3 py-1.5 hover:bg-white">
              <Star size={12} /> Rate & review
            </Link>
          )}
        </div>
      </div>
    </div>
  );
};

/** My Orders: the signed-in customer's real orders from the server. */
const UserOrders = () => {
  usePageSeo({ title: 'My Orders', noindex: true });
  const { isAuthenticated } = useShop();
  const [orders, setOrders] = useState([]);
  const [returns, setReturns] = useState([]);
  const [state, setState] = useState('loading');
  const signedIn = isAuthenticated && !!getCustomerToken();

  const load = useCallback(() => {
    if (!signedIn) return;
    setState('loading');
    api
      .get('/orders/my-orders')
      .then((res) => {
        setOrders(res.data?.data?.orders || []);
        setState('ready');
      })
      .catch(() => setState('error'));
    api
      .get('/returns')
      .then((res) => setReturns(Array.isArray(res.data?.data) ? res.data.data : []))
      .catch(() => {});
  }, [signedIn]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="min-h-screen bg-white py-5 sm:py-6 pb-24">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="border-b border-[#E8D4B5] pb-4 mb-5 flex items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black text-[#6F241D]">
              My Orders{signedIn && state === 'ready' ? ` (${orders.length})` : ''}
            </h1>
            <p className="text-xs text-[#70452F] mt-1">Track your handcrafted orders from Jaipur workshops.</p>
          </div>
          {signedIn && (
            <button type="button" onClick={load} className="p-2 text-[#6F241D] hover:bg-[#FCF8F2] rounded-full" aria-label="Refresh orders">
              <RefreshCw size={16} className={state === 'loading' ? 'animate-spin' : ''} />
            </button>
          )}
        </div>

        {!signedIn ? (
          <div className="text-center py-14 bg-[#FCF8F2] border border-[#E8D4B5] rounded-3xl px-6">
            <Package size={36} className="mx-auto text-[#A94E2C]/50" />
            <h2 className="font-bold text-[#6F241D] mt-3">Log in to see your orders</h2>
            <p className="text-xs text-[#70452F] mt-1 mb-5">Your orders are saved to your account.</p>
            <Link to="/login" state={{ from: '/orders' }} className="bg-[#6F241D] text-white px-6 py-2.5 rounded-full text-xs font-bold">
              Log in
            </Link>
          </div>
        ) : state === 'loading' && orders.length === 0 ? (
          <div className="space-y-4">
            {[0, 1].map((i) => (
              <div key={i} className="h-48 rounded-3xl bg-[#FCF8F2] border border-[#E8D4B5] animate-pulse" />
            ))}
          </div>
        ) : state === 'error' ? (
          <div className="text-center py-12 text-sm text-[#70452F]">
            Could not load your orders.{' '}
            <button type="button" onClick={load} className="font-bold text-[#6F241D] underline">
              Try again
            </button>
          </div>
        ) : orders.length === 0 ? (
          <div className="text-center py-14 bg-[#FCF8F2] border border-[#E8D4B5] rounded-3xl px-6">
            <Package size={36} className="mx-auto text-[#A94E2C]/50" />
            <h2 className="font-bold text-[#6F241D] mt-3">No orders yet</h2>
            <p className="text-xs text-[#70452F] mt-1 mb-5">When you place an order it will show up here.</p>
            <Link to="/shop" className="bg-[#6F241D] text-white px-6 py-2.5 rounded-full text-xs font-bold">
              Start shopping
            </Link>
          </div>
        ) : (
          <div className="space-y-4 sm:space-y-6">
            {orders.map((order) => (
              <OrderCard key={order._id} order={order} returns={returns} onChanged={load} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default UserOrders;
