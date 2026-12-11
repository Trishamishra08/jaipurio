import React, { useEffect, useState } from 'react';
import AdminPageHeader from './AdminPageHeader';
import api from '../../utils/api';

/**
 * Admin → Charges & Commission (QA 62, 87): GST, delivery, cash-on-delivery charge and the
 * commission Jaipurio keeps from seller sales, in one place. Only the fields shown here are sent,
 * so other settings are never overwritten. A new value applies to orders placed after saving;
 * past orders and earnings keep the amounts they were created with.
 */
const FIELDS = [
  { key: 'taxRate', label: 'GST rate (%)', help: 'GST included in product prices, shown on bills and invoices.', min: 0, max: 100, step: '0.01' },
  { key: 'deliveryCharge', label: 'Delivery charge (₹)', help: 'Added to an order below the free-delivery amount.', min: 0, step: '1' },
  { key: 'freeDeliveryThreshold', label: 'Free delivery from (₹)', help: 'Orders at or above this amount ship free.', min: 0, step: '1' },
  { key: 'codCharge', label: 'Cash on delivery charge (₹)', help: 'Extra charge when the customer chooses COD. 0 = no charge.', min: 0, step: '1' },
  {
    key: 'defaultCommissionRate',
    label: 'Default seller commission (%)',
    help: 'What Jaipurio keeps from each seller sale. Leave empty to use the seller plan rate (Starter 15%, Growth 12%, Premium 8%). A rate set on a seller always wins.',
    min: 0,
    max: 100,
    step: '0.01',
    optional: true,
  },
];

const AdminPlatformCharges = () => {
  const [values, setValues] = useState(null);
  const [cod, setCod] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/settings')
      .then((res) => {
        const s = res.data?.data?.settings || res.data?.data || {};
        const next = {};
        FIELDS.forEach((f) => { next[f.key] = s[f.key] ?? ''; });
        setValues(next);
        setCod(s.isCodEnabled !== false);
      })
      .catch((e) => setError(e?.parsedMessage || e?.message || 'Could not load settings'));
  }, []);

  const save = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    const payload = { isCodEnabled: cod };
    for (const f of FIELDS) {
      const raw = values[f.key];
      if (raw === '' || raw == null) {
        if (f.optional) { payload[f.key] = null; continue; }
        setError(`${f.label} is required.`);
        return;
      }
      const n = Number(raw);
      if (!Number.isFinite(n) || n < (f.min ?? 0) || (f.max != null && n > f.max)) {
        setError(`${f.label} must be between ${f.min ?? 0} and ${f.max ?? 'any amount'}.`);
        return;
      }
      payload[f.key] = n;
    }
    if (!window.confirm('Save these charges? They apply to new orders from now on.')) return;
    setSaving(true);
    try {
      await api.put('/settings', payload);
      setMessage('Saved. New orders will use these charges.');
    } catch (err) {
      setError(err?.parsedMessage || err?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <AdminPageHeader title="Charges & Commission" hideAction />
      {error ? <div className="mb-3 text-xs text-rose-600 bg-rose-50 border border-rose-100 rounded-md px-3 py-2">{error}</div> : null}
      {message ? <div className="mb-3 text-xs text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-md px-3 py-2">{message}</div> : null}
      {!values ? (
        <p className="text-xs text-slate-400">Loading…</p>
      ) : (
        <form onSubmit={save} className="admin-card p-5 max-w-3xl space-y-4">
          {FIELDS.map((f) => (
            <label key={f.key} className="admin-field">
              <span>{f.label}</span>
              <input
                type="number"
                inputMode="decimal"
                min={f.min}
                max={f.max}
                step={f.step}
                placeholder={f.optional ? 'Plan rate' : ''}
                value={values[f.key]}
                onChange={(e) => setValues((p) => ({ ...p, [f.key]: e.target.value }))}
              />
              <small className="block text-[11px] text-slate-500 mt-1">{f.help}</small>
            </label>
          ))}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={cod} onChange={(e) => setCod(e.target.checked)} />
            Allow cash on delivery
          </label>
          <p className="text-[11px] text-slate-500">
            Past orders, invoices and seller earnings keep the amounts they were made with.
          </p>
          <button type="submit" className="admin-btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save charges'}</button>
        </form>
      )}
    </div>
  );
};

export default AdminPlatformCharges;
