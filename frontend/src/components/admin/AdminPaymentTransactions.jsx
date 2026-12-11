import React, { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Search, IndianRupee, Landmark, Store, AlertTriangle, RefreshCcw } from 'lucide-react';
import AdminPageHeader from './AdminPageHeader';
import api from '../../utils/api';
import { friendlyTime } from '../../utils/friendlyTime';

/**
 * Payments: Transactions (paid and refunded) and Logs (every attempt), QA rows 63–68:
 * cards with totals on top, who paid whom, a plain status, a readable order label when no
 * order exists, and dates written the way people say them.
 */
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const tone = (label) => {
  const v = String(label || '').toLowerCase();
  if (v === 'paid') return 'admin-badge admin-badge-success';
  if (v.includes('failed') || v.includes('cancel')) return 'admin-badge admin-badge-danger';
  if (v.includes('abandon') || v.includes('awaiting') || v.includes('processing')) return 'admin-badge admin-badge-warning';
  return 'admin-badge admin-badge-info';
};

const GATEWAY = { razorpay: 'Razorpay', cashfree: 'Cashfree', stripe: 'Stripe', cod: 'Cash on delivery', paypal: 'PayPal', bank_transfer: 'Bank transfer' };

const AdminPaymentTransactions = () => {
  const { pathname } = useLocation();
  const isLogs = pathname.endsWith('/logs');
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(null);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    Promise.all([
      api.get(isLogs ? '/payments/logs' : '/payments/transactions'),
      api.get('/payments/summary').catch(() => null),
    ])
      .then(([list, sum]) => {
        if (!live) return;
        setRows(list.data?.data || []);
        setSummary(sum?.data?.data || null);
      })
      .catch((e) => live && setError(e?.parsedMessage || e?.message || 'Could not load payments'))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [isLogs]);

  const statuses = useMemo(() => [...new Set(rows.map((r) => r.statusLabel).filter(Boolean))], [rows]);
  const shown = rows.filter((r) => {
    if (status && r.statusLabel !== status) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return [r.orderLabel, r.customerName, r.customerContact, r.gatewayPaymentId, r.gatewayOrderId, r.statusLabel, r.errorMessage, r.gateway]
      .some((v) => String(v || '').toLowerCase().includes(q));
  });

  const cards = summary ? [
    { label: 'Total collected', value: money(summary.collected), note: `${summary.paidCount} paid`, icon: IndianRupee, cls: 'admin-stat-mint' },
    { label: 'Jaipurio earning (commission)', value: money(summary.adminEarning), note: 'from seller sales', icon: Landmark, cls: 'admin-stat-sky' },
    { label: 'Sellers earning', value: money(summary.sellerEarning), note: 'after commission', icon: Store, cls: 'admin-stat-lilac' },
    { label: 'Refunded', value: money(summary.refunded), note: `${summary.refundedCount} refunds`, icon: RefreshCcw, cls: 'admin-stat-peach' },
    { label: 'Failed / not paid', value: summary.failedCount + summary.pendingCount, note: `${summary.failedCount} failed, ${summary.pendingCount} not finished`, icon: AlertTriangle, cls: 'admin-stat-peach' },
  ] : [];

  return (
    <div>
      <AdminPageHeader title={isLogs ? 'Payments · Logs' : 'Payments · Transactions'} hideAction />
      <p className="text-xs text-slate-500 -mt-2 mb-3">
        {isLogs
          ? 'Every payment attempt, including failed and unfinished checkouts.'
          : 'Payments received from customers and refunds sent back to them.'}
      </p>

      {cards.length ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
          {cards.map(({ label, value, note, icon: Icon, cls }) => (
            <div key={label} className={`admin-stat ${cls}`}>
              <span className="admin-stat-icon"><Icon size={18} /></span>
              <div className="min-w-0">
                <div className="admin-stat-value">{value}</div>
                <div className="admin-stat-label">{label}</div>
                <div className="text-[11px] opacity-70">{note}</div>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {error ? <div className="mb-3 text-xs text-rose-600 bg-rose-50 border border-rose-100 rounded-md px-3 py-2">{error}</div> : null}

      <div className="admin-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-100">
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search customer, order, payment id…"
                className="admin-input pl-8 w-64"
              />
            </div>
            <select className="admin-input w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {statuses.map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          <p className="text-xs text-slate-400">{shown.length} record(s)</p>
        </div>

        <div className="overflow-x-auto">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>From → To</th>
                <th>Amount</th>
                <th>Gateway</th>
                <th>Payment ID</th>
                <th>Status</th>
                {isLogs ? <th>Reason</th> : null}
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr><td colSpan={isLogs ? 8 : 7} className="text-center text-slate-400 py-10">{loading ? 'Loading…' : 'No payments yet'}</td></tr>
              )}
              {shown.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap font-medium">{r.orderLabel}</td>
                  <td>
                    <div className="whitespace-nowrap">{r.fromTo}</div>
                    {r.customerContact ? <div className="text-[11px] text-slate-400">{r.customerContact}</div> : null}
                  </td>
                  <td className="whitespace-nowrap">{money(r.amount)}</td>
                  <td>{GATEWAY[r.gateway] || r.gateway || '—'}{r.method ? <div className="text-[11px] text-slate-400">{r.method}</div> : null}</td>
                  <td className="text-[11px] text-slate-500">{r.gatewayPaymentId || 'Not paid yet'}</td>
                  <td><span className={tone(r.statusLabel)}>{r.statusLabel || r.status}</span></td>
                  {isLogs ? <td className="text-[11px] text-slate-500 max-w-[220px]">{r.errorMessage || '—'}</td> : null}
                  <td className="whitespace-nowrap" title={r.createdAt ? new Date(r.createdAt).toLocaleString('en-IN') : ''}>{friendlyTime(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default AdminPaymentTransactions;
