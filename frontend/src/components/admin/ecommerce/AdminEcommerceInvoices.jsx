import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import EcommerceLayout from './EcommerceLayout';
import AdminDataTable from './AdminDataTable';
import { ecommerceList, syncEcommerceInvoices } from '../../../utils/ecommerceApi';

const formatMoney = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;

export const AdminEcommerceInvoices = () => {
  const navigate = useNavigate();
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [syncing, setSyncing] = useState(false);

  // New orders get their invoice at once (server); the list also catches up on every visit.
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      await syncEcommerceInvoices().catch(() => {});
      const rows = await ecommerceList('invoices');
      setInvoices(rows);
    } catch (err) {
      setLoadError(err.parsedMessage || err.message || 'Failed to load invoices.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSync = async () => {
    setSyncing(true);
    setLoadError('');
    try {
      await syncEcommerceInvoices();
      await load();
    } catch (err) {
      setLoadError(err.parsedMessage || err.message || 'Failed to generate invoices.');
    } finally {
      setSyncing(false);
    }
  };

  const columns = [
    { header: 'Invoice #', accessor: 'invoiceNumber', width: '140px', cell: (row) => <span className="font-semibold text-slate-800">{row.invoiceNumber}</span> },
    { header: 'Order', accessor: 'orderNumber', cell: (row) => <span className="text-blue-600">{row.orderNumber}</span> },
    { header: 'Customer', accessor: 'customerName' },
    { header: 'Amount', accessor: 'amount', filterType: 'number', cell: (row) => <span className="font-bold text-slate-800">{formatMoney(row.amount)}</span> },
    { header: 'Tax', accessor: 'tax', cell: (row) => <span>{formatMoney(row.tax)}</span> },
    {
      header: 'Status',
      accessor: 'status',
      cell: (row) => (
        <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
          row.status === 'Paid' ? 'bg-emerald-100 text-emerald-700' : row.status === 'Refunded' ? 'bg-slate-100 text-slate-600' : 'bg-amber-100 text-amber-700'
        }`}>
          {row.status}
        </span>
      )
    },
    { header: 'Issue Date', accessor: 'issuedAt', filterType: 'date', cell: (row) => <span>{row.issuedAt ? new Date(row.issuedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</span> },
    {
      header: 'Invoice',
      accessor: 'actions',
      sortable: false,
      cell: (row) =>
        row.order ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/admin/ecommerce/invoices/print/${row.order}`);
            }}
            className="px-2 py-1 rounded border border-slate-300 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
          >
            View / Print
          </button>
        ) : '—',
    },
  ];

  return (
    <EcommerceLayout breadcrumb={['INVOICES']}>
      {loadError && (
        <div className="mb-3 px-3 py-2 rounded-md bg-rose-50 text-rose-700 text-xs font-medium border border-rose-200">
          {loadError}
        </div>
      )}
      <AdminDataTable
        columns={columns}
        data={invoices}
        createLabel={syncing ? 'Generating…' : 'Generate invoices from orders'}
        exportName="invoices"
        onRowClick={(row) => row.order && navigate(`/admin/ecommerce/invoices/print/${row.order}`)}
        onCreate={handleSync}
        showReload
        onReload={load}
        searchPlaceholder="Search invoices..."
      />
      {loading && <div className="text-center text-xs text-slate-400 py-4">Loading…</div>}
    </EcommerceLayout>
  );
};

export default AdminEcommerceInvoices;
