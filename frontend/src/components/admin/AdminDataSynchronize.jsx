import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Box, Upload, Download, Check, AlertCircle, X, FileSpreadsheet } from 'lucide-react';
import * as XLSX from 'xlsx';
import api from '../../utils/api';

/*
 * Admin → Tools → Export/Import (QA 11 Dec 2026). Before, imports waited a second and said
 * "Successfully processed" without sending anything, and some exports wrote sample rows.
 * Now:
 *   - every export downloads real data from the server (CSV, opens in Excel);
 *   - every import reads the CSV/Excel file, shows a preview of what will change, and only
 *     writes after "Apply". Nothing is deleted; products and categories are only added.
 * Locations use their own importer/exporter pages. The site has no translation system, so the
 * translation cards were removed.
 */

const EXPORT_ITEMS = [
  { id: 'locations', title: 'Locations', description: 'Countries, states and cities.', link: '/admin/locations/exporter' },
  { id: 'products', title: 'Products', description: 'All products with SKU, price, category, store and stock.', type: 'products' },
  { id: 'inventory', title: 'Product inventory', description: 'Stock per product (edit and import it back).', type: 'inventory' },
  { id: 'categories', title: 'Product categories', description: 'Categories with their parent.', type: 'categories' },
  { id: 'orders', title: 'Orders', description: 'Orders with customer, items, total and status.', type: 'orders' },
  { id: 'posts', title: 'Posts', description: 'Blog posts with category and status.', type: 'posts' },
];

const IMPORT_ITEMS = [
  { id: 'locations', title: 'Locations', description: 'Import countries, states and cities.', link: '/admin/locations/importer' },
  {
    id: 'products',
    title: 'Products',
    description: 'Add new products as drafts (existing SKUs are left alone).',
    type: 'products',
    columns: 'name, price, category, sku (optional), sale_price (optional), description (optional)',
  },
  {
    id: 'prices',
    title: 'Product prices',
    description: 'Change prices in bulk; you see old and new prices before applying.',
    type: 'prices',
    columns: 'id or sku, price, sale_price (optional; empty removes the sale price)',
    warn: 'Prices change on the live shop for every row you apply.',
  },
  {
    id: 'inventory',
    title: 'Product inventory',
    description: 'Set stock in bulk (tip: export inventory, edit, import).',
    type: 'inventory',
    columns: 'id or sku, stock, track_quantity (optional yes/no)',
  },
  {
    id: 'categories',
    title: 'Product categories',
    description: 'Add new categories (existing ones are left alone).',
    type: 'categories',
    columns: 'name, parent (optional, an existing category name), slug (optional)',
  },
];

const normaliseKey = (k) => String(k).trim().toLowerCase().replace(/[\s-]+/g, '_');

const readRows = async (file) => {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const raw = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false });
  return raw.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [normaliseKey(k), typeof v === 'string' ? v.trim() : v])));
};

const Card = ({ item, icon: Icon, onClick, busy }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={busy}
    className="text-left flex items-start gap-4 p-4 rounded-lg border border-slate-100 bg-white hover:border-slate-300 hover:shadow-2xs transition-all cursor-pointer group disabled:opacity-60"
  >
    <div className="w-10 h-10 rounded-md bg-slate-50 border border-slate-100 flex items-center justify-center shrink-0 text-slate-400 group-hover:text-blue-600 group-hover:border-blue-200 transition-colors">
      <Icon size={18} />
    </div>
    <div className="flex-1 min-w-0">
      <h3 className="font-semibold text-[13px] text-slate-800 group-hover:text-blue-600 transition-colors leading-tight mb-1">
        {item.title}{busy ? ' …' : ''}
      </h3>
      <p className="text-xs text-slate-400 leading-normal">{item.description}</p>
    </div>
  </button>
);

const AdminDataSynchronize = () => {
  const navigate = useNavigate();
  const [modal, setModal] = useState(null);
  const [exportingId, setExportingId] = useState(null);
  const [toast, setToast] = useState(null);
  const [file, setFile] = useState(null);
  const [rows, setRows] = useState([]);
  const [result, setResult] = useState(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 5000);
  };

  const handleExport = async (item) => {
    if (item.link) { navigate(item.link); return; }
    setExportingId(item.id);
    try {
      const res = await api.get(`/admin-tools/export/${item.type}`, { responseType: 'blob' });
      const disposition = res.headers?.['content-disposition'] || '';
      const name = (disposition.match(/filename="([^"]+)"/) || [])[1] || `jaipurio-${item.type}.csv`;
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('success', `${item.title} downloaded (${name}).`);
    } catch (err) {
      showToast('error', err.parsedMessage || err.message || `Could not export ${item.title}.`);
    } finally {
      setExportingId(null);
    }
  };

  const openImport = (item) => {
    if (item.link) { navigate(item.link); return; }
    setModal(item);
    setFile(null);
    setRows([]);
    setResult(null);
    setError('');
  };

  const close = () => { if (!working) setModal(null); };

  const pickFile = async (f) => {
    setFile(f);
    setResult(null);
    setError('');
    if (!f) { setRows([]); return; }
    try {
      const r = await readRows(f);
      if (!r.length) setError('The file has no rows under the header.');
      setRows(r);
    } catch {
      setRows([]);
      setError('Could not read this file. Use CSV or Excel (.xlsx) with a header row.');
    }
  };

  const send = async (apply) => {
    if (!rows.length) return;
    if (apply && modal.warn && !window.confirm(`${modal.warn}\n\nApply ${result?.ok || 0} row(s)?`)) return;
    setWorking(true);
    setError('');
    try {
      const res = await api.post(`/admin-tools/import/${modal.type}`, { rows, apply });
      const data = res.data?.data;
      setResult(data);
      if (apply) {
        showToast('success', `${modal.title}: ${data.changed} change(s) saved, ${data.skipped} row(s) skipped.`);
      }
    } catch (err) {
      setError(err?.response?.data?.message || err.parsedMessage || err.message || 'Import failed.');
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto pb-12">
      <div className="mb-4">
        <nav className="flex items-center gap-2 text-xs font-semibold tracking-wider text-slate-400 uppercase">
          <Link to="/admin" className="text-blue-600 hover:underline">DASHBOARD</Link>
          <span>/</span>
          <span className="text-slate-500">TOOLS</span>
          <span>/</span>
          <span className="text-blue-600 font-bold">EXPORT/IMPORT DATA</span>
        </nav>
      </div>

      {toast && (
        <div className={`mb-4 p-3 text-xs rounded-md flex items-center gap-2 border ${toast.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
          {toast.type === 'success' ? <Check size={15} className="text-emerald-600 shrink-0" /> : <AlertCircle size={15} className="text-rose-600 shrink-0" />}
          <span>{toast.message}</span>
        </div>
      )}

      <div className="bg-white rounded-lg border border-slate-200 shadow-2xs p-6 md:p-8 space-y-8">
        <div>
          <h2 className="text-base font-semibold text-slate-800 mb-4 tracking-tight">Export</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {EXPORT_ITEMS.map((item) => (
              <Card key={item.id} item={item} icon={Download} busy={exportingId === item.id} onClick={() => handleExport(item)} />
            ))}
          </div>
        </div>
        <div className="pt-4 border-t border-slate-100">
          <h2 className="text-base font-semibold text-slate-800 mb-4 tracking-tight">Import</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {IMPORT_ITEMS.map((item) => (
              <Card key={item.id} item={item} icon={item.link ? Box : Upload} onClick={() => openImport(item)} />
            ))}
          </div>
          <p className="mt-4 text-[11px] text-slate-500">
            Imports never delete anything. You always see a preview first; nothing changes until you press Apply.
          </p>
        </div>
      </div>

      {modal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-2xs flex items-center justify-center p-4" onClick={close}>
          <div className="bg-white rounded-lg border border-slate-200 shadow-xl max-w-2xl w-full p-6 relative max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={close} className="absolute right-4 top-4 text-slate-400 hover:text-slate-600 p-1" aria-label="Close">
              <X size={18} />
            </button>
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-md bg-blue-50 text-blue-600 flex items-center justify-center"><Upload size={18} /></div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Import {modal.title.toLowerCase()}</h3>
                <p className="text-xs text-slate-400">{modal.description}</p>
              </div>
            </div>
            <p className="mb-3 text-[11px] text-slate-600 bg-slate-50 border border-slate-100 rounded-md px-3 py-2">
              Columns: <span className="font-mono">{modal.columns}</span>
            </p>
            {modal.warn ? <p className="mb-3 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">{modal.warn}</p> : null}

            <label htmlFor="import-file-upload" className="block border-2 border-dashed border-slate-200 rounded-lg p-5 text-center hover:border-slate-300 cursor-pointer bg-slate-50/50">
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={(e) => pickFile(e.target.files?.[0] || null)}
                className="hidden"
                id="import-file-upload"
              />
              <FileSpreadsheet className="mx-auto text-slate-400 mb-2" size={26} />
              <span className="text-xs font-medium text-slate-700 block">{file ? `${file.name} · ${rows.length} row(s)` : 'Choose a CSV or Excel file'}</span>
            </label>

            {error ? <p className="mt-3 text-xs text-rose-600">{error}</p> : null}

            {result ? (
              <div className="mt-4">
                <p className="text-xs text-slate-700 mb-2">
                  {result.applied
                    ? `Saved: ${result.changed} change(s). Skipped: ${result.skipped}.`
                    : `Preview: ${result.ok} row(s) ready, ${result.skipped} will be skipped. Nothing is saved yet.`}
                  {result.truncated ? ' Only the first 2000 rows were read.' : ''}
                </p>
                <div className="max-h-64 overflow-auto border border-slate-100 rounded-md">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-50 sticky top-0">
                      <tr><th className="text-left px-2 py-1">Row</th><th className="text-left px-2 py-1">Product / name</th><th className="text-left px-2 py-1">Now</th><th className="text-left px-2 py-1">After</th></tr>
                    </thead>
                    <tbody>
                      {result.preview.map((p) => (
                        <tr key={p.line} className={p.ok ? '' : 'text-rose-600'}>
                          <td className="px-2 py-1">{p.line}</td>
                          <td className="px-2 py-1">{p.ok ? p.name : p.note}</td>
                          <td className="px-2 py-1">{p.ok ? String(p.before) : ''}</td>
                          <td className="px-2 py-1">{p.ok ? String(p.after) : 'skipped'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            <div className="flex items-center justify-end gap-2 pt-4">
              <button type="button" onClick={close} className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-md">
                {result?.applied ? 'Close' : 'Cancel'}
              </button>
              {!result?.applied ? (
                <button
                  type="button"
                  disabled={working || !rows.length}
                  onClick={() => send(false)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 text-slate-700 rounded-md disabled:opacity-50"
                >
                  {working && !result ? 'Checking…' : 'Preview'}
                </button>
              ) : null}
              {result && !result.applied ? (
                <button
                  type="button"
                  disabled={working || !result.ok}
                  onClick={() => send(true)}
                  className="px-5 py-2 text-xs font-medium bg-black hover:bg-neutral-800 text-white rounded-md disabled:opacity-50"
                >
                  {working ? 'Applying…' : `Apply ${result.ok} row(s)`}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminDataSynchronize;
