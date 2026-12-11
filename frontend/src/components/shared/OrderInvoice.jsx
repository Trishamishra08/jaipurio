import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { FiArrowLeft, FiPrinter } from 'react-icons/fi';
import api from '../../utils/api';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '—');

/**
 * Printable invoice of one order, for the customer (/orders/:orderId/invoice), the seller
 * (/vendor/orders/:orderId/invoice: only that seller's items) and the admin
 * (/admin/ecommerce/invoices/print/:orderId). "Print / Save as PDF" uses the browser's print.
 */
const OrderInvoice = () => {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const [inv, setInv] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get(`/orders/${orderId}/invoice`)
      .then((res) => setInv(res.data?.data || null))
      .catch((err) => setError(err.parsedMessage || err.response?.data?.message || err.message || 'Could not load the invoice.'));
  }, [orderId]);

  const back = () => (window.history.length > 1 ? navigate(-1) : navigate('/'));

  if (error) {
    return (
      <div className="min-h-screen bg-white p-6 text-center">
        <p className="text-sm text-rose-600 mb-4">{error}</p>
        <button type="button" onClick={back} className="text-sm underline">Go back</button>
      </div>
    );
  }
  if (!inv) return <div className="min-h-screen bg-white p-6 text-center text-sm text-slate-400">Loading invoice…</div>;

  const ship = inv.shipTo || {};
  const t = inv.totals || {};

  return (
    <div className="min-h-screen bg-slate-100 print:bg-white py-4 px-3 sm:px-6" style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}>
      <style>{'@media print { .no-print { display: none !important; } @page { margin: 12mm; } }'}</style>
      <div className="no-print max-w-3xl mx-auto flex items-center justify-between gap-2 mb-3">
        <button type="button" onClick={back} className="inline-flex items-center gap-1.5 text-sm text-slate-700 px-3 py-2 rounded-md bg-white border border-slate-200">
          <FiArrowLeft size={15} /> Back
        </button>
        <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 text-sm text-white px-3 py-2 rounded-md bg-[#3F261B]">
          <FiPrinter size={15} /> Print / Save as PDF
        </button>
      </div>

      <div className="max-w-3xl mx-auto bg-white rounded-lg print:rounded-none shadow-sm print:shadow-none p-5 sm:p-8 text-[13px] text-slate-800">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <img src="/jaipurio_logo.png" alt="Jaipurio" className="h-10 w-auto mb-2" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
            <p className="font-semibold">Jaipurio</p>
            <p className="text-slate-500">jaipurio.in</p>
          </div>
          <div className="text-right">
            <h1 className="text-xl font-bold tracking-wide">TAX INVOICE</h1>
            <p className="mt-1"><span className="text-slate-500">Invoice</span> {inv.invoiceNumber}</p>
            <p><span className="text-slate-500">Order</span> #{inv.orderNumber}</p>
            <p><span className="text-slate-500">Date</span> {day(inv.date)}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 py-4 border-b border-slate-200">
          <div>
            <p className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Sold by</p>
            {inv.sellers.map((s) => (
              <div key={s.id || s.storeName} className="mb-2">
                <p className="font-semibold">{s.storeName}</p>
                {s.businessName && s.businessName !== s.storeName ? <p>{s.businessName}</p> : null}
                {s.address ? <p className="text-slate-600">{s.address}</p> : null}
                {s.gstNumber ? <p>GSTIN: {s.gstNumber}</p> : null}
              </div>
            ))}
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Billed to</p>
            <p className="font-semibold">{inv.buyer.name}</p>
            {inv.buyer.phone ? <p>{inv.buyer.phone}</p> : null}
            {inv.buyer.email ? <p className="break-all">{inv.buyer.email}</p> : null}
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Ship to</p>
            <p>{[ship.address, ship.town, ship.city].filter(Boolean).join(', ') || '—'}</p>
            <p>{[ship.postalCode, ship.country].filter(Boolean).join(', ')}</p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full my-4 text-left">
            <thead>
              <tr className="border-b border-slate-300 text-[11px] uppercase text-slate-500">
                <th className="py-2 pr-2">Item</th>
                <th className="py-2 px-2 text-right">Qty</th>
                <th className="py-2 px-2 text-right">Price</th>
                <th className="py-2 pl-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {inv.items.map((it, i) => (
                <tr key={i} className="border-b border-slate-100 align-top">
                  <td className="py-2 pr-2">
                    {it.name}
                    {inv.sellers.length > 1 ? <span className="block text-[11px] text-slate-500">Sold by {it.seller}</span> : null}
                  </td>
                  <td className="py-2 px-2 text-right">{it.qty}</td>
                  <td className="py-2 px-2 text-right whitespace-nowrap">{inr(it.price)}</td>
                  <td className="py-2 pl-2 text-right whitespace-nowrap">{inr(it.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex justify-end">
          <dl className="w-full sm:w-72 space-y-1.5">
            <div className="flex justify-between"><dt className="text-slate-600">Items</dt><dd>{inr(t.subtotal)}</dd></div>
            {t.discount ? <div className="flex justify-between"><dt className="text-slate-600">Discount{inv.couponCode ? ` (${inv.couponCode})` : ''}</dt><dd>− {inr(t.discount)}</dd></div> : null}
            {inv.scope === 'order' ? <div className="flex justify-between"><dt className="text-slate-600">Delivery</dt><dd>{t.shipping ? inr(t.shipping) : 'Free'}</dd></div> : null}
            {t.otherCharges ? <div className="flex justify-between"><dt className="text-slate-600">Other charges (COD)</dt><dd>{inr(t.otherCharges)}</dd></div> : null}
            <div className="flex justify-between border-t border-slate-300 pt-2 text-base font-bold"><dt>Total</dt><dd>{inr(t.total)}</dd></div>
            {t.taxIncluded ? <div className="flex justify-between text-[12px] text-slate-500"><dt>Includes GST{inv.taxRate ? ` (${inv.taxRate}%)` : ''}</dt><dd>{inr(t.taxIncluded)}</dd></div> : null}
          </dl>
        </div>

        <div className="mt-6 pt-4 border-t border-slate-200 text-[12px] text-slate-600 flex flex-wrap justify-between gap-2">
          <p>Payment: {inv.paymentMethod} · {inv.paymentStatus}{inv.paidAt ? ` on ${day(inv.paidAt)}` : ''}</p>
          <p>Order status: {inv.orderStatus}</p>
        </div>
        {inv.scope === 'seller' ? (
          <p className="mt-2 text-[11px] text-slate-500">This invoice covers only your items in this order. Delivery and order-level discounts are on the customer's full invoice.</p>
        ) : null}
        <p className="mt-4 text-[11px] text-slate-400 text-center">This is a computer-generated invoice.</p>
      </div>
    </div>
  );
};

export default OrderInvoice;
