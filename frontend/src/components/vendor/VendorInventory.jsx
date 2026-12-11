import React, { useEffect, useState } from 'react';
import VendorPage from './VendorPage';
import RowCards from '../shared/RowCards';
import api from '../../utils/api';

const keyOf = (item) => item._id || item.id;

/**
 * Stock per product. It goes down by itself when an order is placed and back up when an item
 * is cancelled; set it here when new pieces arrive. Cards on phones (the table could not scroll).
 */
const VendorInventory = () => {
  const [items, setItems] = useState([]);
  const [draft, setDraft] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savedId, setSavedId] = useState('');

  useEffect(() => {
    api
      .get('/inventory')
      .then((res) => setItems(Array.isArray(res.data?.data) ? res.data.data : []))
      .catch((err) => setError(err.parsedMessage || err.message || 'Could not load inventory.'))
      .finally(() => setLoading(false));
  }, []);

  const saveStock = async (item) => {
    const id = keyOf(item);
    const stock = Number(draft[id] ?? item.stock);
    if (!Number.isFinite(stock) || stock < 0) return setError('Stock must be 0 or more.');
    setError('');
    try {
      const res = await api.put(`/inventory/${id}`, { stock, warehouse: item.warehouse });
      const saved = res.data?.data || {};
      setItems((prev) => prev.map((row) => (keyOf(row) === id ? { ...row, ...saved, stock } : row)));
      setDraft((p) => ({ ...p, [id]: undefined }));
      setSavedId(id);
      setTimeout(() => setSavedId(''), 2000);
    } catch (err) {
      setError(err.parsedMessage || err.message || 'Stock was not saved.');
    }
  };

  const low = items.filter((i) => i.lowStock).length;
  const out = items.filter((i) => i.stockStatus === 'Out of Stock').length;

  const columns = [
    { key: 'title', label: 'Product', title: true, render: (i) => i.title || i.name },
    {
      key: 'stockStatus',
      label: 'Status',
      title: true,
      render: (i) => <span className={`admin-badge ${i.stockStatus === 'Out of Stock' ? 'admin-badge-danger' : i.lowStock ? 'admin-badge-warning' : 'admin-badge-success'}`}>{i.stockStatus}{i.lowStock ? ' · low' : ''}</span>,
    },
    { key: 'sku', label: 'SKU', render: (i) => i.sku || '—' },
    { key: 'warehouse', label: 'Warehouse', render: (i) => i.warehouse || '—' },
    { key: 'trackQuantity', label: 'Track qty', render: (i) => (i.trackQuantity ? 'On' : 'Off') },
    {
      key: 'stock',
      label: 'Stock',
      render: (i) => (
        <input
          className="admin-input w-24 text-right"
          type="number"
          min="0"
          inputMode="numeric"
          value={draft[keyOf(i)] ?? (i.stockCounted === false ? '' : i.stock)}
          placeholder={i.stockCounted === false ? 'Not set' : ''}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setDraft((p) => ({ ...p, [keyOf(i)]: e.target.value }))}
        />
      ),
    },
  ];

  return (
    <VendorPage
      title="Inventory"
      hint="Stock goes down by itself when an order is placed and back up when an item is cancelled. At 0 (with Track qty on) the product shows Out of Stock."
    >
      <div className="grid grid-cols-3 gap-3 mb-3">
        <div className="admin-mini-card admin-mini-mint"><strong>{items.length}</strong><span>Products</span></div>
        <div className="admin-mini-card admin-mini-peach"><strong>{low}</strong><span>Low stock</span></div>
        <div className="admin-mini-card admin-mini-lilac"><strong>{out}</strong><span>Out of stock</span></div>
      </div>
      {error ? <div className="mb-3 px-3 py-2 rounded-md bg-rose-50 text-rose-700 text-xs border border-rose-200">{error}</div> : null}
      {loading ? (
        <p className="text-xs text-slate-400">Loading…</p>
      ) : (
        <RowCards
          columns={columns}
          rows={items}
          rowKey={keyOf}
          empty="No products yet."
          actions={(i) => (
            <button type="button" className="admin-btn-primary" onClick={() => saveStock(i)}>
              {savedId === keyOf(i) ? 'Saved ✓' : 'Save stock'}
            </button>
          )}
        />
      )}
    </VendorPage>
  );
};

export default VendorInventory;
