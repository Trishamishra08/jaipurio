import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import VendorPage from './VendorPage';
import RowCards from '../shared/RowCards';
import { fetchEarnings } from '../../utils/marketplaceApi';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** Earnings from the server only (it used to fall back to sample orders). Cards on phones. */
const VendorEarnings = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchEarnings()
      .then(setData)
      .catch((err) => setError(err.parsedMessage || err.message || 'Could not load earnings.'));
  }, []);

  const rows = data?.rows || [];
  const columns = [
    { key: 'order', label: 'Order', title: true, render: (r) => `#${r.order}` },
    { key: 'earningStatus', label: 'Balance', title: true, render: (r) => <span className="admin-badge admin-badge-info">{r.earningStatus}</span> },
    { key: 'productName', label: 'Product', render: (r) => r.productName || '—' },
    { key: 'status', label: 'Order status', render: (r) => r.status || '—' },
    { key: 'total', label: 'Sale', render: (r) => inr(r.total) },
    { key: 'commission', label: 'Commission', render: (r) => `− ${inr(r.commission)}` },
    { key: 'net', label: 'You get', render: (r) => <strong>{inr(r.net)}</strong> },
    {
      key: 'availableOn',
      label: 'Available',
      render: (r) =>
        r.earningStatus === 'Pending'
          ? r.availableOn ? `from ${day(r.availableOn)}` : '7 days after the order is completed'
          : r.availableOn ? day(r.availableOn) : '—',
    },
  ];

  return (
    <VendorPage
      title="Earnings"
      hint="Each sale minus commission. It stays Pending until the order is completed and its 7-day return window closes, then becomes Available to withdraw."
      extra={<Link to="/vendor/payouts" className="admin-btn-primary">Withdraw</Link>}
    >
      {error ? <div className="mb-3 px-3 py-2 rounded-md bg-rose-50 text-rose-700 text-xs border border-rose-200">{error}</div> : null}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        <div className="admin-stat admin-stat-mint"><div><div className="admin-stat-value">{inr(data?.available)}</div><div className="admin-stat-label">Available to withdraw</div></div></div>
        <div className="admin-stat admin-stat-peach">
          <div>
            <div className="admin-stat-value">{inr(data?.pending)}</div>
            <div className="admin-stat-label">Pending{data?.nextReleaseAt ? ` · next on ${day(data.nextReleaseAt)}` : ''}</div>
          </div>
        </div>
        <div className="admin-stat admin-stat-sky"><div><div className="admin-stat-value">{inr((data?.locked || 0) + (data?.cleared || 0))}</div><div className="admin-stat-label">Withdrawn / requested</div></div></div>
        <div className="admin-stat admin-stat-lilac"><div><div className="admin-stat-value">{inr(data?.commission)}</div><div className="admin-stat-label">Commission</div></div></div>
      </div>
      {data ? <RowCards columns={columns} rows={rows} empty="No earnings yet. They appear when an order with your products is completed." /> : !error ? <p className="text-xs text-slate-400">Loading…</p> : null}
    </VendorPage>
  );
};

export default VendorEarnings;
