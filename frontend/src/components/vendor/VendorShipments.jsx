import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import VendorPage from './VendorPage';
import RowCards from '../shared/RowCards';
import api from '../../utils/api';
import { shortId } from '../../utils/shortId';

/** Shipments of this seller's accepted orders. Cards on phones (the table could not scroll). */
const VendorShipments = () => {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/orders/shipments')
      .then((res) => setRows((Array.isArray(res.data?.data) ? res.data.data : []).filter((o) => o.shipment)))
      .catch((err) => setError(err.parsedMessage || err.message || 'Could not load shipments.'))
      .finally(() => setLoading(false));
  }, []);

  const columns = [
    { key: 'order', label: 'Order', title: true, render: (o) => `#${shortId(o.id)}` },
    { key: 'status', label: 'Shipping status', title: true, render: (o) => <span className="admin-badge admin-badge-info">{o.shipment?.status || 'Not created'}</span> },
    { key: 'customer', label: 'Customer', render: (o) => o.customer || '—' },
    { key: 'number', label: 'Shipment number', render: (o) => o.shipment?.number || '—' },
    { key: 'method', label: 'Method', render: (o) => o.shipment?.method || '—' },
    { key: 'awb', label: 'AWB / courier', render: (o) => [o.awbCode, o.courierName].filter(Boolean).join(' · ') || '—' },
    { key: 'note', label: 'Note', render: (o) => o.shipment?.note || '—' },
  ];

  return (
    <VendorPage
      title="Shipments"
      hint="A shipment starts when you accept an order: Processing → Dispatched → Delivered. Tap one to update it."
      extra={<Link to="/vendor/orders" className="admin-btn-light">All orders</Link>}
    >
      {error ? <div className="mb-3 px-3 py-2 rounded-md bg-rose-50 text-rose-700 text-xs border border-rose-200">{error}</div> : null}
      {loading ? (
        <p className="text-xs text-slate-400">Loading…</p>
      ) : (
        <RowCards
          columns={columns}
          rows={rows}
          empty="No shipments yet. Accept an order to start one."
          onRowClick={(o) => navigate(`/vendor/orders?order=${o._id}`)}
        />
      )}
    </VendorPage>
  );
};

export default VendorShipments;
