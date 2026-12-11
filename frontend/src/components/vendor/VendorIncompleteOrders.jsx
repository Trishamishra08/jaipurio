import React, { useEffect, useState } from 'react';
import VendorPage from './VendorPage';
import RowCards from '../shared/RowCards';
import api from '../../utils/api';

const when = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');

/**
 * Checkouts with this seller's products where the online payment was not completed.
 * Real records only: it used to show another seller's sample rows (QA 11 Dec 2026).
 */
const VendorIncompleteOrders = () => {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/incomplete-orders')
      .then((res) => setRows(Array.isArray(res.data?.data) ? res.data.data : []))
      .catch((err) => setError(err.parsedMessage || err.message || 'Could not load incomplete orders.'))
      .finally(() => setLoading(false));
  }, []);

  const columns = [
    { key: 'code', label: 'Code', title: true },
    { key: 'status', label: 'Status', title: true, render: (r) => <span className="admin-badge admin-badge-warning">{r.status}</span> },
    { key: 'customer', label: 'Customer' },
    {
      key: 'items',
      label: 'Your products',
      render: (r) => (r.items?.length ? r.items.map((it) => `${it.name} × ${it.qty}`).join(', ') : '—'),
    },
    { key: 'amount', label: 'Amount' },
    { key: 'createdAt', label: 'Started', render: (r) => when(r.createdAt) },
  ];

  return (
    <VendorPage
      title="Incomplete Orders"
      hint="Checkouts with your products where the customer did not finish paying. They are not orders: nothing to pack or ship."
    >
      {error ? <div className="mb-3 px-3 py-2 rounded-md bg-rose-50 text-rose-700 text-xs border border-rose-200">{error}</div> : null}
      {loading ? (
        <p className="text-xs text-slate-400">Loading…</p>
      ) : (
        <RowCards columns={columns} rows={rows} empty="No unfinished checkouts with your products." />
      )}
    </VendorPage>
  );
};

export default VendorIncompleteOrders;
