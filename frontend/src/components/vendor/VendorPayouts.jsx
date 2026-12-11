import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import VendorPage from './VendorPage';
import RowCards from '../shared/RowCards';
import { fetchEarnings, fetchPayouts, requestPayout } from '../../utils/marketplaceApi';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const STATUS_CLASS = {
  Completed: 'admin-badge-success',
  Refused: 'admin-badge-danger',
  Canceled: 'admin-badge-danger',
  Processing: 'admin-badge-info',
  Pending: 'admin-badge-warning',
};

/**
 * Two flows (QA 11 Dec 2026):
 *  - Withdraw: ask for money from the Available balance to the bank/UPI on file.
 *  - Payout history: every request and what the admin did with it (approved, sent, paid, refused).
 */
const VendorPayouts = () => {
  const [tab, setTab] = useState('withdraw');
  const [summary, setSummary] = useState(null);
  const [items, setItems] = useState([]);
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [sum, rows] = await Promise.all([fetchEarnings(), fetchPayouts()]);
      setSummary(sum);
      setItems(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setError(err?.parsedMessage || err?.message || 'Could not load payouts.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const available = Number(summary?.availableNow ?? summary?.available ?? 0);
  const account = summary?.payoutAccount;
  const kycOk = !account || account.kycStatus === 'Verified';
  const feeRate = Number(summary?.withdrawalFeeRate || 0);

  const withdraw = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const value = amount === '' ? null : Number(amount);
    if (value != null && !(value > 0)) return setError('Enter an amount more than ₹0, or leave it empty to withdraw everything available.');
    if (value != null && value > available) return setError(`You can withdraw up to ${inr(available)}.`);
    setBusy(true);
    try {
      const row = await requestPayout(value ?? undefined);
      setNotice(`Withdrawal of ${inr(row?.amount)} requested. Jaipurio will review it and send it to your account; follow it under Payout history.`);
      setAmount('');
      await load();
      setTab('history');
    } catch (err) {
      setError(err?.parsedMessage || err?.message || 'Withdrawal request failed');
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    { key: 'id', label: 'Request', title: true, render: (p) => p.payoutNumber || p.id },
    { key: 'status', label: 'Status', title: true, render: (p) => <span className={`admin-badge ${STATUS_CLASS[p.status] || 'admin-badge-warning'}`}>{p.status}</span> },
    { key: 'amount', label: 'Amount', render: (p) => inr(p.amount) },
    { key: 'fee', label: 'Fee', render: (p) => inr(p.fee) },
    { key: 'paymentMethod', label: 'To', render: (p) => p.paymentMethod || 'Bank transfer' },
    { key: 'transactionId', label: 'Bank reference', render: (p) => p.transactionId || '—' },
    { key: 'createdAt', label: 'Requested', render: (p) => day(p.createdAt) },
  ];

  return (
    <VendorPage title="Payouts" hint="Withdraw your Available earnings to your bank. Jaipurio approves each request and sends the money; you see every step under Payout history.">
      <div className="flex gap-1.5 mb-3">
        {[
          ['withdraw', 'Withdraw'],
          ['history', `Payout history${items.length ? ` (${items.length})` : ''}`],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3 py-1.5 rounded-full text-[12px] font-semibold border ${tab === key ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {error ? <div className="mb-3 px-3 py-2 rounded-md bg-rose-50 text-rose-700 text-xs border border-rose-200">{error}</div> : null}
      {notice ? <div className="mb-3 px-3 py-2 rounded-md bg-emerald-50 text-emerald-700 text-xs border border-emerald-200">{notice}</div> : null}

      {tab === 'withdraw' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="admin-card p-4 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="admin-stat admin-stat-mint"><div><div className="admin-stat-value">{inr(available)}</div><div className="admin-stat-label">Available now</div></div></div>
              <div className="admin-stat admin-stat-peach"><div><div className="admin-stat-value">{inr(summary?.pending)}</div><div className="admin-stat-label">Pending</div></div></div>
            </div>
            {available <= 0 ? (
              <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md p-2.5">
                Nothing to withdraw yet.{' '}
                {Number(summary?.pending) > 0
                  ? summary?.nextReleaseAt
                    ? `${inr(summary.pending)} is pending: the first part becomes available on ${day(summary.nextReleaseAt)}, when the order's 7-day return window closes.`
                    : `${inr(summary.pending)} is pending: it becomes available 7 days after each order is completed.`
                  : 'Earnings appear when an order with your products is completed.'}{' '}
                <Link to="/vendor/earnings" className="underline">See earnings</Link>
              </p>
            ) : null}
            <form onSubmit={withdraw} className="space-y-2.5">
              <label className="admin-field">
                <span>Amount (leave empty to withdraw all {inr(available)})</span>
                <input type="number" min="1" step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={String(available || '')} disabled={available <= 0} />
              </label>
              {feeRate > 0 ? <p className="text-[11px] text-slate-500">A {Math.round(feeRate * 10000) / 100}% withdrawal fee applies.</p> : null}
              <button type="submit" className="admin-btn-primary w-full sm:w-auto" disabled={busy || available <= 0 || !kycOk}>
                {busy ? 'Requesting…' : 'Request withdrawal'}
              </button>
              {!kycOk ? <p className="text-[11px] text-rose-600">Your KYC is {account?.kycStatus?.toLowerCase() || 'not verified'}: withdrawals open once Jaipurio verifies it.</p> : null}
            </form>
          </div>
          <div className="admin-card p-4 text-xs text-slate-700 space-y-1.5">
            <h3 className="text-sm font-semibold mb-1">Money goes to</h3>
            {account ? (
              <>
                <p>{account.accountHolderName || '—'}</p>
                <p>{account.bankName || 'Bank'} {account.accountEnding ? `· A/c ending ${account.accountEnding}` : ''}</p>
                {account.ifscCode ? <p>IFSC {account.ifscCode}</p> : null}
                {account.upiId ? <p>UPI {account.upiId}</p> : null}
                <p className="text-[11px] text-slate-500 pt-1">To change these, go to <Link to="/vendor/settings" className="underline">Settings</Link>.</p>
              </>
            ) : (
              <p>Loading…</p>
            )}
          </div>
        </div>
      ) : (
        <RowCards columns={columns} rows={items} empty="No withdrawals yet." />
      )}
    </VendorPage>
  );
};

export default VendorPayouts;
