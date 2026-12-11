import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import EcommerceLayout from './EcommerceLayout';
import AdminDataTable from './AdminDataTable';
import { fetchAdminProducts } from '../../../utils/marketplaceApi';
import api from '../../../utils/api';
import { FiCheck, FiEdit, FiTrash2, FiX } from 'react-icons/fi';

const PENDING = 'Pending Approval';
// Same size for every action button so the column lines up.
const ACTION_BTN =
  'inline-flex items-center justify-center gap-1 h-7 px-2 rounded-md border text-[11px] font-semibold whitespace-nowrap transition disabled:opacity-50 disabled:cursor-not-allowed';

const STATUS_STYLE = {
  Published: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  [PENDING]: 'bg-amber-50 text-amber-700 border-amber-200',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  Draft: 'bg-slate-100 text-slate-600 border-slate-200',
};

const mapProductRow = (p, idx = 0) => ({
  id: String(p._id || p.id || idx),
  name: p.title || p.name,
  type: 'Physical',
  image: p.image || (Array.isArray(p.images) ? p.images[0] : '') || '',
  price: `₹${Number(p.salePrice || p.price || 0).toLocaleString('en-IN')}.0`,
  oldPrice: p.salePrice && p.price && p.salePrice < p.price ? `₹${Number(p.price).toLocaleString('en-IN')}.0` : null,
  stockStatus: p.stockStatus || (Number(p.stock) > 0 ? 'In stock' : 'Out of stock'),
  quantity: p.stock ?? p.quantity ?? 0,
  sku: p.sku || '',
  sortOrder: 0,
  createdAt: p.createdAt ? String(p.createdAt).slice(0, 10) : '',
  status: p.lifecycle || (p.published ? 'Published' : 'Draft'),
  store: p.vendor?.storeName || p.vendor?.fullName || '—',
  rejectReason: p.rejectReason || '',
});

export const AdminEcommerceProducts = ({ pendingOnly = false }) => {
  const navigate = useNavigate();
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const rows = await fetchAdminProducts();
      const mapped = rows.map(mapProductRow);
      // Pending page: what sellers sent for review, oldest first (first come, first served).
      setProducts(pendingOnly
        ? mapped.filter((r) => r.status === PENDING).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        : mapped);
    } catch (err) {
      setLoadError(err.parsedMessage || err.message || 'Failed to load products.');
    } finally {
      setLoading(false);
    }
  }, [pendingOnly]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const handleDelete = async (row) => {
    if (!window.confirm(`Delete "${row.name}"? This cannot be undone.`)) return;
    try {
      await api.delete(`/products/${row.id}`);
      await loadProducts();
    } catch (err) {
      setLoadError(err.parsedMessage || err.message || 'Failed to delete product.');
    }
  };

  // Approve = publish on the shop; Reject needs a reason. The seller is notified either way.
  const setStatus = async (row, lifecycle) => {
    let rejectReason;
    if (lifecycle === 'Rejected') {
      rejectReason = window.prompt(`Why is "${row.name}" rejected? The seller will see this reason.`, '');
      if (rejectReason === null) return;
      if (!rejectReason.trim()) {
        setLoadError('Please write a reason to reject the product.');
        return;
      }
    } else if (!window.confirm(`Approve "${row.name}"? It goes live on the shop.`)) {
      return;
    }
    setBusyId(row.id);
    setLoadError('');
    setNotice('');
    try {
      await api.put(`/products/${row.id}/status`, { lifecycle, rejectReason });
      setNotice(lifecycle === 'Published' ? `"${row.name}" approved and live.` : `"${row.name}" rejected. The seller has been told why.`);
      window.dispatchEvent(new Event('jaipurio:admin-badges-refresh'));
      await loadProducts();
    } catch (err) {
      setLoadError(err.parsedMessage || err.message || 'Could not change the product status.');
    } finally {
      setBusyId('');
    }
  };

  const columns = [
    { header: 'ID', accessor: 'id', width: '65px' },
    {
      header: 'Image',
      accessor: 'image',
      width: '60px',
      sortable: false,
      cell: (row) =>
        row.image ? (
          <img
            src={row.image}
            alt={row.name}
            className="w-10 h-10 object-cover rounded-md border border-slate-200"
          />
        ) : (
          <div className="w-10 h-10 rounded-md border border-dashed border-slate-300 bg-slate-50" title="No image" />
        )
    },
    {
      header: 'Products',
      accessor: 'name',
      cell: (row) => (
        <div>
          <Link
            to={`/admin/ecommerce/products/edit/${row.id}`}
            className="font-semibold text-blue-600 hover:text-blue-800 hover:underline line-clamp-1 block text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            {row.name}
          </Link>
          <span className="text-[11px] text-slate-400"> — {row.type}</span>
        </div>
      )
    },
    {
      header: 'Price',
      accessor: 'price',
      cell: (row) => (
        <div className="text-xs">
          <span className="font-bold text-slate-800">{row.price}</span>
          {row.oldPrice && (
            <span className="ml-1.5 text-slate-400 line-through text-[11px]">{row.oldPrice}</span>
          )}
        </div>
      )
    },
    {
      header: 'Stock status',
      accessor: 'stockStatus',
      cell: (row) => (
        <span className={`inline-block whitespace-nowrap px-2 py-0.5 rounded-full text-[11px] font-semibold border ${/out/i.test(row.stockStatus) ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'}`}>
          {row.stockStatus}
        </span>
      )
    },
    { header: 'Quantity', accessor: 'quantity', cell: (row) => <span className="font-medium">{row.quantity}</span> },
    { header: 'SKU', accessor: 'sku', cell: (row) => <span className="font-mono text-slate-600 text-[11px]">{row.sku}</span> },
    { header: 'Sort order', accessor: 'sortOrder' },
    { header: 'Created At', accessor: 'createdAt' },
    {
      header: 'Status',
      accessor: 'status',
      cell: (row) => (
        <span
          title={row.status === 'Rejected' && row.rejectReason ? `Reason: ${row.rejectReason}` : undefined}
          className={`inline-block whitespace-nowrap px-2 py-0.5 rounded-full text-[11px] font-semibold border ${STATUS_STYLE[row.status] || 'bg-blue-50 text-blue-700 border-blue-200'}`}
        >
          {row.status}
        </span>
      )
    },
    { header: 'Store', accessor: 'store' },
    {
      header: 'Operations',
      sortable: false,
      width: '180px',
      cell: (row) => {
        const canApprove = row.status === PENDING || row.status === 'Rejected';
        const canReject = row.status === PENDING;
        const busy = busyId === row.id;
        const stop = (fn) => (e) => {
          e.stopPropagation();
          fn();
        };
        return (
          <div className="flex flex-col gap-1.5 w-[168px]">
            {(canApprove || canReject) && (
              <div className="grid grid-cols-2 gap-1.5">
                {canApprove && (
                  <button type="button" disabled={busy} onClick={stop(() => setStatus(row, 'Published'))}
                    className={`${ACTION_BTN} border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100`}>
                    <FiCheck size={12} />
                    <span>Approve</span>
                  </button>
                )}
                {canReject && (
                  <button type="button" disabled={busy} onClick={stop(() => setStatus(row, 'Rejected'))}
                    className={`${ACTION_BTN} border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100`}>
                    <FiX size={12} />
                    <span>Reject</span>
                  </button>
                )}
              </div>
            )}
            <div className="grid grid-cols-2 gap-1.5">
              <Link to={`/admin/ecommerce/products/edit/${row.id}`} onClick={(e) => e.stopPropagation()}
                className={`${ACTION_BTN} border-blue-300 bg-white text-blue-700 hover:bg-blue-50`}>
                <FiEdit size={12} />
                <span>Edit</span>
              </Link>
              <button type="button" disabled={busy} onClick={stop(() => handleDelete(row))}
                className={`${ACTION_BTN} border-red-300 bg-white text-red-600 hover:bg-red-50`}>
                <FiTrash2 size={12} />
                <span>Delete</span>
              </button>
            </div>
          </div>
        );
      }
    }
  ];

  return (
    <EcommerceLayout breadcrumb={pendingOnly ? ['PRODUCTS', 'PENDING APPROVAL'] : ['PRODUCTS']}>
      {pendingOnly && (
        <p className="mb-3 text-xs text-slate-500">
          Products sellers sent for review, oldest first. Approve puts a product live; Reject sends your reason to the seller.
        </p>
      )}
      {notice && (
        <div className="mb-3 px-3 py-2 rounded-md bg-emerald-50 text-emerald-700 text-xs font-medium border border-emerald-200">
          {notice}
        </div>
      )}
      {loadError && (
        <div className="mb-3 px-3 py-2 rounded-md bg-rose-50 text-rose-700 text-xs font-medium border border-rose-200">
          {loadError}
        </div>
      )}
      <AdminDataTable
        deleteRow={(row) => api.delete(`/products/${row.id}`)}
        onAfterBulk={loadProducts}
        columns={columns}
        data={products}
        showCreate={!pendingOnly}
        createLabel="Create"
        onCreate={() => navigate('/admin/ecommerce/products/create')}
        onRowClick={(row) => navigate(`/admin/ecommerce/products/edit/${row.id}`)}
        searchPlaceholder="Search products..."
        showReload
        onReload={loadProducts}
      />
      {loading && <div className="text-center text-xs text-slate-400 py-4">Loading products…</div>}
      {!loading && pendingOnly && !products.length && !loadError && (
        <div className="text-center text-xs text-slate-400 py-4">No products waiting for approval.</div>
      )}
    </EcommerceLayout>
  );
};

export default AdminEcommerceProducts;
