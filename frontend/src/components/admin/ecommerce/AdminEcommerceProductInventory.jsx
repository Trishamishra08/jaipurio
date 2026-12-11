import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import EcommerceLayout from './EcommerceLayout';
import { FiRefreshCw, FiSearch, FiChevronDown } from 'react-icons/fi';
import { fetchInventory } from '../../../utils/marketplaceApi';
import api from '../../../utils/api';
import IdChip from '../../shared/IdChip';

const mapInventoryRow = (p) => ({
  id: String(p._id || p.id),
  image: p.image || (Array.isArray(p.images) ? p.images[0] : '') || '/planter.png',
  name: p.title || p.name,
  sku: p.sku || '',
  storehouseManagement: p.trackQuantity !== false,
  quantity: Number(p.stock) || 0,
  stockStatus: p.stockStatus || 'In Stock',
});

// ─── Storehouse Management Dropdown ────────────────────────────────────────────
const StorehouseDropdown = ({ value, onChange }) => (
  <div className="relative inline-block">
    <select
      value={value ? 'yes' : 'no'}
      onChange={(e) => onChange(e.target.value === 'yes')}
      className="appearance-none border border-slate-300 rounded-md text-xs px-3 py-1.5 pr-7 bg-white text-slate-700 cursor-pointer focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 min-w-[80px]"
    >
      <option value="yes">Yes</option>
      <option value="no">No</option>
    </select>
    <FiChevronDown
      size={12}
      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
    />
  </div>
);

// ─── Quantity Cell — dropdown "In stock" when storehouse=No, number when Yes ───
// QA 134: the page did not save. Stock now saves when you leave the box or press Enter (not on
// every key), the box follows the saved value, and "In stock / Out of stock" really saves.
const QuantityCell = ({ storehouseManagement, quantity, stockStatus, onChangeQty, onChangeStatus, state }) => {
  const [val, setVal] = useState(String(quantity ?? 0));
  useEffect(() => { setVal(String(quantity ?? 0)); }, [quantity]);
  const commit = () => {
    const n = Math.max(0, parseInt(val, 10) || 0);
    setVal(String(n));
    if (n !== Number(quantity)) onChangeQty(n);
  };
  const badge = state === 'saving' ? <span className="ml-2 text-[10px] text-slate-400">Saving…</span>
    : state === 'saved' ? <span className="ml-2 text-[10px] text-emerald-600">Saved</span>
    : state === 'error' ? <span className="ml-2 text-[10px] text-rose-600">Not saved</span> : null;

  if (!storehouseManagement) {
    // Storehouse management OFF → show "In stock" dropdown (non-managed)
    return (
      <div className="relative inline-block">
        <select
          className="appearance-none border border-slate-300 rounded-md text-xs px-3 py-1.5 pr-7 bg-white text-slate-700 cursor-pointer focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 min-w-[90px]"
          value={stockStatus === 'Out of Stock' ? 'out_of_stock' : 'in_stock'}
          onChange={(e) => onChangeStatus(e.target.value === 'out_of_stock' ? 'Out of Stock' : 'In Stock')}
        >
          <option value="in_stock">In stock</option>
          <option value="out_of_stock">Out of stock</option>
        </select>
        <FiChevronDown
          size={12}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
        />
        {badge}
      </div>
    );
  }

  // Storehouse management ON → show editable number input
  return (
    <span className="inline-flex items-center">
    <input
      type="number"
      min="0"
      inputMode="numeric"
      value={val}
      onChange={(e) => setVal(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
      className="w-20 border border-slate-300 rounded-md text-xs px-2.5 py-1.5 bg-white text-slate-800 font-medium focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
    />
      {badge}
    </span>
  );
};

// ─── Main Component ─────────────────────────────────────────────────────────────
export const AdminEcommerceProductInventory = () => {
  const [inventory, setInventory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [saveState, setSaveState] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const rows = await fetchInventory();
      setInventory((Array.isArray(rows) ? rows : []).map(mapInventoryRow));
    } catch (err) {
      setLoadError(err.parsedMessage || err.message || 'Failed to load inventory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const updateRow = async (id, field, value) => {
    const row = inventory.find((r) => r.id === id);
    if (!row) return;
    const next = { ...row, [field]: value };
    setInventory((prev) => prev.map((r) => (r.id === id ? next : r)));
    setSaveState((s) => ({ ...s, [id]: 'saving' }));
    setLoadError('');
    try {
      const res = await api.put(`/inventory/${id}`, {
        stock: next.quantity,
        trackQuantity: next.storehouseManagement,
        stockStatus: next.stockStatus,
      });
      const saved = res.data?.data;
      if (saved) setInventory((prev) => prev.map((r) => (r.id === id ? { ...mapInventoryRow(saved), image: r.image } : r)));
      setSaveState((s) => ({ ...s, [id]: 'saved' }));
      setTimeout(() => setSaveState((s) => (s[id] === 'saved' ? { ...s, [id]: undefined } : s)), 2000);
    } catch (err) {
      setInventory((prev) => prev.map((r) => (r.id === id ? row : r)));
      setSaveState((s) => ({ ...s, [id]: 'error' }));
      setLoadError(err.parsedMessage || err.message || 'Failed to update stock.');
    }
  };

  const filtered = inventory.filter((item) => {
    if (!search) return true;
    return (
      item.name.toLowerCase().includes(search.toLowerCase()) ||
      item.sku.toLowerCase().includes(search.toLowerCase()) ||
      item.id.includes(search)
    );
  });

  const totalPages = Math.ceil(filtered.length / pageSize) || 1;
  const paginated = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <EcommerceLayout breadcrumb={['PRODUCTS', 'PRODUCT INVENTORY']}>
      {loadError && (
        <div className="mb-3 px-3 py-2 rounded-md bg-rose-50 text-rose-700 text-xs font-medium border border-rose-200">
          {loadError}
        </div>
      )}
      <div className="bg-white rounded-md border border-slate-200 shadow-2xs">

        {/* ── Top Toolbar: Search + Reload ── */}
        <div className="p-3 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="relative">
            <input
              type="text"
              placeholder="Search..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setCurrentPage(1); }}
              className="w-52 border border-slate-300 rounded-md text-xs py-1.5 pl-3 pr-8 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            />
            <FiSearch className="absolute right-2.5 top-2.5 text-slate-400" size={13} />
          </div>
          <button
            onClick={load}
            className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
          >
            <FiRefreshCw size={13} className="text-slate-500" />
            <span>{loading ? 'Loading…' : 'Reload'}</span>
          </button>
        </div>

        {/* ── Table ── */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="w-10 px-3 py-2.5 text-center">
                  <input type="checkbox" className="rounded-sm border-slate-300 h-3.5 w-3.5" />
                </th>
                <th className="px-3.5 py-2.5 w-16">
                  <div className="flex items-center gap-1">ID <span className="text-slate-400 text-[9px]">↕</span></div>
                </th>
                <th className="px-3.5 py-2.5 w-14">Image</th>
                <th className="px-3.5 py-2.5">Products</th>
                <th className="px-3.5 py-2.5 w-44">Storehouse Management</th>
                <th className="px-3.5 py-2.5 w-32">Quantity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
              {paginated.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-10 text-slate-400">
                    No records found
                  </td>
                </tr>
              ) : (
                paginated.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="w-10 px-3 py-3 text-center">
                      <input type="checkbox" className="rounded-sm border-slate-300 h-3.5 w-3.5" />
                    </td>
                    <td className="px-3.5 py-3"><IdChip id={row.id} /></td>
                    <td className="px-3.5 py-3">
                      <img
                        src={row.image}
                        alt={row.name}
                        className="w-10 h-10 object-cover rounded border border-slate-200 bg-slate-50"
                        onError={(e) => {
                          e.target.src = 'https://placehold.co/40x40/f1f5f9/94a3b8?text=IMG';
                        }}
                      />
                    </td>
                    <td className="px-3.5 py-3">
                      <Link
                        to={`/admin/ecommerce/products/edit/${row.id}`}
                        className="text-blue-600 hover:underline font-medium leading-snug block text-[12px]"
                      >
                        {row.name}
                      </Link>
                      <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
                        SKU: {row.sku}
                      </div>
                    </td>
                    <td className="px-3.5 py-3">
                      <StorehouseDropdown
                        value={row.storehouseManagement}
                        onChange={(val) => updateRow(row.id, 'storehouseManagement', val)}
                      />
                    </td>
                    <td className="px-3.5 py-3">
                      <QuantityCell
                        storehouseManagement={row.storehouseManagement}
                        quantity={row.quantity}
                        stockStatus={row.stockStatus}
                        state={saveState[row.id]}
                        onChangeQty={(val) => updateRow(row.id, 'quantity', val)}
                        onChangeStatus={(val) => updateRow(row.id, 'stockStatus', val)}
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* ── Pagination ── */}
        <div className="p-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <select
              value={pageSize}
              onChange={(e) => { setPageSize(Number(e.target.value)); setCurrentPage(1); }}
              className="border border-slate-300 rounded-md py-1 px-2 text-xs bg-white focus:outline-none"
            >
              <option value={10}>10</option>
              <option value={30}>30</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
            <span>
              {filtered.length === 0
                ? 'No record'
                : `Show from ${(currentPage - 1) * pageSize + 1} to ${Math.min(
                    currentPage * pageSize,
                    filtered.length
                  )} in ${filtered.length} records`}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 border border-slate-300 rounded-md text-xs hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none"
            >
              « Previous
            </button>
            <span className="px-2.5 py-1 bg-blue-600 text-white rounded-md text-xs font-semibold">
              {currentPage}
            </span>
            <button
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 border border-slate-300 rounded-md text-xs hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none"
            >
              Next »
            </button>
          </div>
        </div>
      </div>
    </EcommerceLayout>
  );
};

export default AdminEcommerceProductInventory;
