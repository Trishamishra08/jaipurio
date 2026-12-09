import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FiEdit2, FiTrash2, FiPackage } from 'react-icons/fi';
import VendorPage from './VendorPage';
import { fetchVendorProducts, deleteProduct } from '../../utils/marketplaceApi';

// Seller product list as cards (the old table did not scroll on phones, so columns were cut off).
const LIFECYCLE_STYLE = {
  Published: 'bg-green-50 text-green-700 border-green-200',
  'Pending Approval': 'bg-blue-50 text-blue-700 border-blue-200',
  Rejected: 'bg-red-50 text-red-700 border-red-200',
  Draft: 'bg-slate-100 text-slate-600 border-slate-200',
};

const money = (n) => {
  const v = Number(n);
  return Number.isFinite(v) && v > 0 ? `₹${v.toLocaleString('en-IN')}` : '';
};

const formatDate = (d) => {
  const t = d ? new Date(d) : null;
  return t && !Number.isNaN(t.getTime())
    ? t.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : '';
};

const prettyStatus = (v) => {
  const t = String(v).replace(/[_-]+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
};

const Field = ({ label, children }) => (
  <div className="min-w-0">
    <dt className="text-[10px] uppercase tracking-wide text-slate-400 font-semibold">{label}</dt>
    <dd className="text-xs text-slate-700 mt-0.5 break-words">{children || '—'}</dd>
  </div>
);

const ProductCard = ({ item, onDelete, deleting }) => {
  const id = item._id || item.id;
  const image = item.image || (Array.isArray(item.images) ? item.images[0] : '');
  const lifecycle = item.lifecycle || (item.published ? 'Published' : 'Draft');
  const sale = money(item.salePrice);
  const regular = money(item.oldPrice || item.price);
  const showSale = sale && sale !== regular;
  const stockLabel = item.trackQuantity === false
    ? 'Not tracked (always in stock)'
    : `${item.stock ?? 0} in stock${item.stockStatus ? ` · ${prettyStatus(item.stockStatus)}` : ''}`;

  return (
    <article className="admin-card p-3 flex flex-col gap-3">
      <div className="flex gap-3">
        <div className="w-20 h-20 shrink-0 rounded-md bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center">
          {image ? (
            <img src={image} alt={item.title || ''} className="w-full h-full object-cover" loading="lazy" />
          ) : (
            <FiPackage className="text-slate-300" size={26} />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-slate-800 leading-snug break-words">{item.title || item.name || 'Untitled product'}</h2>
          <span className={`inline-block mt-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${LIFECYCLE_STYLE[lifecycle] || LIFECYCLE_STYLE.Draft}`}>
            {lifecycle}
          </span>
          {(sale || regular) && (
            <p className="mt-1.5 text-sm font-semibold text-slate-800">
              {showSale ? sale : regular}
              {showSale && regular ? <span className="ml-2 text-xs font-normal text-slate-400 line-through">{regular}</span> : null}
            </p>
          )}
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
        <Field label="SKU">{item.sku}</Field>
        <Field label="Category">{item.category}</Field>
        <Field label="Stock">{stockLabel}</Field>
        <Field label="Live on site">{item.published ? 'Yes' : 'No'}</Field>
        <Field label="Last updated">{formatDate(item.updatedAt || item.createdAt)}</Field>
      </dl>

      <div className="flex gap-2 pt-1 border-t border-slate-100">
        <Link
          to={`/vendor/add-product?id=${id}`}
          className="admin-btn-light flex-1 inline-flex items-center justify-center gap-1.5 mt-2"
        >
          <FiEdit2 size={13} /> Edit
        </Link>
        <button
          type="button"
          onClick={() => onDelete(item)}
          disabled={deleting}
          className="flex-1 mt-2 inline-flex items-center justify-center gap-1.5 rounded-md border border-red-200 text-red-600 text-xs font-semibold py-2 hover:bg-red-50 disabled:opacity-50"
        >
          <FiTrash2 size={13} /> {deleting ? 'Deleting…' : 'Delete'}
        </button>
      </div>
    </article>
  );
};

/** Header search (?q=): match the seller's own products by name or SKU. */
const matchesSearch = (item, q) => {
  if (!q) return true;
  const hay = `${item.title || ''} ${item.name || ''} ${item.sku || ''}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((word) => hay.includes(word));
};

const VendorProducts = () => {
  const [params] = useSearchParams();
  const query = (params.get('q') || '').trim();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deletingId, setDeletingId] = useState('');

  useEffect(() => {
    fetchVendorProducts()
      .then((rows) => setItems(Array.isArray(rows) ? rows : []))
      .catch((err) => setError(err?.parsedMessage || 'Could not load your products. Reload to try again.'))
      .finally(() => setLoading(false));
  }, []);

  const handleDelete = async (item) => {
    const id = item._id || item.id;
    if (!id) return;
    if (!window.confirm(`Delete "${item.title || 'this product'}"? This cannot be undone.`)) return;
    setDeletingId(id);
    setError('');
    try {
      await deleteProduct(id);
      setItems((prev) => prev.filter((p) => (p._id || p.id) !== id));
    } catch (err) {
      setError(err?.parsedMessage || err?.message || 'Could not delete the product.');
    } finally {
      setDeletingId('');
    }
  };

  const shown = items.filter((item) => matchesSearch(item, query));

  return (
    <VendorPage
      title="Products"
      hint="Lifecycle: Draft → Submit for review → Pending Approval → Admin publishes. Stock status is independent of Published."
      extra={<Link to="/vendor/add-product" className="admin-btn-primary">Add product</Link>}
    >
      {error ? (
        <div className="mb-3 rounded-md border border-red-200 bg-red-50 text-red-700 text-xs p-3">{error}</div>
      ) : null}
      {query && !loading ? (
        <div className="mb-3 flex items-center justify-between gap-2 text-xs text-slate-600">
          <span>
            {shown.length} result{shown.length === 1 ? '' : 's'} for <strong>&ldquo;{query}&rdquo;</strong>
          </span>
          <Link to="/vendor/products" className="font-semibold text-[#6F241D] hover:underline">Clear search</Link>
        </div>
      ) : null}
      {loading ? (
        <p className="text-xs text-slate-500">Loading your products…</p>
      ) : items.length === 0 ? (
        <div className="admin-card p-6 text-center text-sm text-slate-500">
          You have not added any products yet.
        </div>
      ) : shown.length === 0 ? (
        <div className="admin-card p-6 text-center text-sm text-slate-500">
          No product matches &ldquo;{query}&rdquo;. Search by product name or SKU.
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((item) => (
            <ProductCard
              key={item._id || item.id}
              item={item}
              onDelete={handleDelete}
              deleting={deletingId === (item._id || item.id)}
            />
          ))}
        </div>
      )}
    </VendorPage>
  );
};

export default VendorProducts;
