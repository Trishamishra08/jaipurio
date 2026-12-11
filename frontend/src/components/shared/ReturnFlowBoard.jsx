import React, { useCallback, useEffect, useState } from 'react';
import api from '../../utils/api';

const STEPS = [
  'Return Request created',
  'Vendor Review',
  'Vendor accepts',
  'Customer ships item back',
  'Vendor inspects',
  'Vendor initiates refund',
  'Payment status: Refunded',
  'Commission reversed',
];
const REJECTED = 'Rejected — admin dispute available';

/**
 * Return requests from the server only: a seller sees its own, the admin sees all.
 * It used to start from saved sample returns (another seller's data) and, when the server
 * refused a step, moved the step on screen anyway (QA 11 Dec 2026).
 */
const ReturnFlowBoard = ({ role = 'admin' }) => {
  const [items, setItems] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.get('/returns');
      const rows = Array.isArray(res.data?.data) ? res.data.data : [];
      setItems(rows);
      setSelectedId((cur) => cur || String(rows[0]?._id || ''));
      setError('');
    } catch (err) {
      setError(err.parsedMessage || err.message || 'Could not load returns.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const selected = items.find((item) => String(item._id) === selectedId) || null;

  const act = async (path) => {
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.put(`/returns/${selected._id}/${path}`);
      const saved = res.data?.data;
      if (saved) setItems((prev) => prev.map((item) => (String(item._id) === String(saved._id) ? { ...item, ...saved } : item)));
      else await load();
    } catch (err) {
      setError(err.parsedMessage || err.message || 'The change was not saved.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <p className="text-xs text-slate-400">Loading returns…</p>;

  return (
    <div className="space-y-3">
      {error && <div className="px-3 py-2 rounded-md bg-rose-50 text-rose-700 text-xs border border-rose-200">{error}</div>}
      {!items.length ? (
        <div className="admin-card p-6 text-center text-xs text-slate-500">No return or exchange requests yet.</div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
          <div className="xl:col-span-5 flex flex-col gap-2">
            {items.map((item) => (
              <button
                type="button"
                key={item._id}
                onClick={() => setSelectedId(String(item._id))}
                className={`admin-card p-3 text-left flex items-start justify-between gap-2 ${String(item._id) === selectedId ? 'ring-2 ring-[#f0dccb] bg-[#f8eee6]' : ''}`}
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-800">{item.id || 'Return'}</p>
                  <p className="text-[11px] text-slate-500">Order #{item.orderId} · {item.createdAt}</p>
                  {item.customer ? <p className="text-[11px] text-slate-500">{item.customer}</p> : null}
                </div>
                <span className="admin-badge admin-badge-warning shrink-0 max-w-[50%] text-right">{item.status}</span>
              </button>
            ))}
          </div>
          {selected && (
            <div className="admin-card xl:col-span-7 p-4 space-y-3">
              <h2 className="text-sm font-semibold">{selected.id} · {selected.customer}</h2>
              {selected.type || selected.kind ? <p className="text-xs text-slate-500">{selected.type || selected.kind}</p> : null}
              <p className="text-sm text-slate-600 break-words">{selected.reason}</p>
              <p className="text-xs text-slate-400">{selected.photos || 0} photo(s) submitted</p>
              <ol className="space-y-1 text-sm">
                {STEPS.map((step) => (
                  <li key={step} className={selected.status === step ? 'font-semibold text-[#9a6540]' : 'text-slate-500'}>
                    {STEPS.indexOf(selected.status) >= STEPS.indexOf(step) ? '●' : '○'} {step}
                  </li>
                ))}
                {selected.status === REJECTED ? <li className="font-semibold text-rose-600">● {REJECTED}</li> : null}
              </ol>
              <div className="flex flex-wrap gap-2">
                {role === 'vendor' && selected.status === 'Vendor Review' ? (
                  <>
                    <button type="button" className="admin-btn-light" disabled={busy} onClick={() => act('reject')}>Reject</button>
                    <button type="button" className="admin-btn-primary" disabled={busy} onClick={() => act('advance')}>Accept return</button>
                  </>
                ) : selected.status !== 'Commission reversed' && selected.status !== REJECTED ? (
                  <button type="button" className="admin-btn-primary" disabled={busy} onClick={() => act('advance')}>
                    {busy ? 'Saving…' : `Next step: ${STEPS[STEPS.indexOf(selected.status) + 1] || 'done'}`}
                  </button>
                ) : null}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ReturnFlowBoard;
