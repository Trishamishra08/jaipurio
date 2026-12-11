import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Mail,
  Folder,
  Link2,
  Languages,
  Palette,
  Key,
  Box,
  Table,
  Globe,
  Gauge,
  MessageSquare,
  Check,
  AlertCircle,
  X,
  Save,
  Send,
  RefreshCcw,
} from 'lucide-react';
import api from '../../utils/api';
import AdminAiKeys from './AdminAiKeys';
import { resetTableDefaults } from '../../utils/adminTableDefaults';

/*
 * Admin → Settings (QA 11 Dec 2026: "the options behave static").
 * Before: every card saved fields the database did not have, so nothing was kept or used,
 * and some showed made-up values (an "API key", G-XXXX ids).
 * Now each card is one of:
 *   - fields that are saved AND used (email sender name/footer, blocked email domains,
 *     admin table defaults, Google Analytics id),
 *   - the real server values, read-only, with where to change them (SMTP, storage, cache,
 *     rate limits, URLs),
 *   - real actions (send a test email, clear the cache) or a link to the page that does it.
 * Secrets (SMTP password, keys) are never shown or edited here: they live in the server env.
 */

const yesNo = (v) => (v ? 'Yes' : 'No');

const CARDS = {
  common: [
    {
      id: 'email',
      title: 'Email',
      description: 'Email sending status, sender name and a test email',
      icon: Mail,
      info: (i) => [
        ['Email sending set up', i.email.configured ? 'Yes' : 'No: add SMTP_HOST, SMTP_USER, SMTP_PASS in the server env (Coolify)'],
        ['Mail server', i.email.host ? `${i.email.host}:${i.email.port}` : '—'],
        ['From address', i.email.from || '—'],
      ],
      fields: [{ key: 'emailSenderName', label: 'Sender name shown in the inbox', type: 'text', placeholder: 'Jaipurio' }],
      action: 'test-email',
    },
    {
      id: 'email-templates',
      title: 'Email templates',
      description: 'A footer line added under every email Jaipurio sends',
      icon: Mail,
      fields: [{ key: 'emailFooterText', label: 'Email footer line', type: 'text', placeholder: 'Jaipurio · Handcrafted in Jaipur · jaipurio.in' }],
      note: 'Used for all emails, for example the seller approval email.',
    },
    {
      id: 'email-rules',
      title: 'Email rules',
      description: 'Block throw-away email providers on seller sign-up',
      icon: Mail,
      fields: [{ key: 'emailBlockedDomains', label: 'Blocked email domains (comma separated)', type: 'textarea', placeholder: 'mailinator.com, tempmail.com, 10minutemail.com' }],
      note: 'A seller signing up with one of these domains is asked to use another email.',
    },
    {
      id: 'media',
      title: 'Media',
      description: 'Where images are stored and upload limits',
      icon: Folder,
      info: (i) => [
        ['Storage', i.media.storage],
        ['Image optimiser', i.media.imageOptimizer],
        ['Largest upload', `${i.media.maxUploadMb} MB`],
        ['Allowed files', i.media.allowedTypes],
      ],
      linkTo: { to: '/admin/media', label: 'Open media library' },
    },
    {
      id: 'permalink',
      title: 'Permalink',
      description: 'URL structure of products, categories, blog and pages',
      icon: Link2,
      info: (i) => [
        ['Product', i.urls.product],
        ['Category', i.urls.category],
        ['Blog post', i.urls.blog],
        ['Page', i.urls.page],
      ],
      note: 'These are fixed so existing links and Google rankings keep working. Old URLs are moved with SEO → Redirects.',
      linkTo: { to: '/admin/seo/redirects', label: 'Open redirects' },
    },
    {
      id: 'languages',
      title: 'Languages',
      description: 'Website language',
      icon: Languages,
      info: (i) => [['Website language', i.language], ['Other languages', 'Not enabled']],
    },
    {
      id: 'admin-appearance',
      title: 'Admin appearance',
      description: 'Logo, favicon, colours and site texts',
      icon: Palette,
      link: '/admin/theme/options/opt-text-subsection-general',
    },
    {
      id: 'api-settings',
      title: 'API Settings',
      description: 'Request limits that protect the site',
      icon: Key,
      info: (i) => [
        ['Limits switched on', yesNo(i.rateLimits.enabled)],
        ['OTP requests per minute', i.rateLimits.otpPerMinute],
        ['Login attempts per minute', i.rateLimits.loginPerMinute],
        ['Shop pages per minute', i.rateLimits.publicPerMinute],
        ['Account actions per minute', i.rateLimits.appPerMinute],
        ['Uploads per minute', i.rateLimits.uploadPerMinute],
      ],
      note: 'Changed with RATE_LIMIT_* values in the server env. Payment keys are under Payments → Payment methods.',
    },
    {
      id: 'cache',
      title: 'Cache',
      description: 'Speed cache for the shop, and clearing it',
      icon: Box,
      info: (i) => [['Cache engine', i.cache.engine], ['Connected', yesNo(i.cache.connected)]],
      note: 'Clear the cache if a change does not show on the shop yet.',
      action: 'clear-cache',
    },
    {
      id: 'datatables',
      title: 'Datatables',
      description: 'Rows per page, search and export on admin tables',
      icon: Table,
      fields: [
        { key: 'datatables.pageLength', label: 'Rows per page', type: 'select', options: ['10', '30', '50', '100'] },
        { key: 'datatables.showSearch', label: 'Show search box', type: 'bool' },
        { key: 'datatables.showExport', label: 'Show export button', type: 'bool' },
      ],
    },
    {
      id: 'website-tracking',
      title: 'Website Tracking',
      description: 'Google Analytics on the shop',
      icon: Globe,
      fields: [{ key: 'googleAnalyticsId', top: true, label: 'Google Analytics 4 measurement ID', type: 'text', placeholder: 'G-ABC123XYZ', pattern: /^(G-[A-Z0-9]{4,})?$/i, patternMsg: 'The ID starts with G- (or leave it empty for no tracking).' }],
      note: 'Empty = no Google Analytics. It loads only after the visitor accepts cookies. Meta Pixel is set in Theme Options.',
    },
    {
      id: 'optimize',
      title: 'Optimize',
      description: 'How the site is kept fast',
      icon: Gauge,
      info: (i) => [
        ['HTML, CSS and JS', 'Minified at build time'],
        ['Images', i.media.imageOptimizer],
        ['Shop data', `Cached (${i.cache.engine})`],
        ['Source maps', 'Off in production'],
        ['Environment', i.environment],
      ],
    },
  ],
  localization: [
    {
      id: 'locales',
      title: 'Locales',
      description: 'Time zone, currency and dates',
      icon: Globe,
      info: (i) => [['Time zone', i.timeZone], ['Currency', i.currency], ['Date style', '11 Dec 2026']],
    },
    {
      id: 'theme-translations',
      title: 'Theme Translations',
      description: 'Edit the texts shown on the shop',
      icon: Languages,
      link: '/admin/theme/options/opt-text-subsection-general',
    },
    {
      id: 'other-translations',
      title: 'Other Translations',
      description: 'Translations of admin and seller panels',
      icon: MessageSquare,
      info: () => [['Admin and seller panels', 'English only'], ['Translations', 'Not enabled']],
    },
  ],
};

const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
const setPath = (obj, path, value) => {
  const keys = path.split('.');
  const out = { ...obj };
  let cur = out;
  keys.slice(0, -1).forEach((k) => { cur[k] = { ...(cur[k] || {}) }; cur = cur[k]; });
  cur[keys[keys.length - 1]] = value;
  return out;
};

const AdminBotbleSettings = () => {
  const navigate = useNavigate();
  const [activeItem, setActiveItem] = useState(null);
  const [settings, setSettings] = useState({});
  const [info, setInfo] = useState(null);
  const [draft, setDraft] = useState({});
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState('');
  const [toast, setToast] = useState(null);
  const [formError, setFormError] = useState('');

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const load = useCallback(() => {
    api.get('/admin-tools/options').then((res) => setSettings(res.data?.data || {})).catch(() => {});
    api.get('/admin-tools/system-info').then((res) => setInfo(res.data?.data || null)).catch(() => setInfo(null));
  }, []);

  useEffect(() => { load(); }, [load]);

  const valueOf = (field) => {
    const raw = field.top ? settings[field.key] : getPath(settings.adminOptions || {}, field.key);
    if (field.type === 'bool') return raw !== false;
    if (field.type === 'select') return raw != null ? String(raw) : field.options[0];
    return raw ?? '';
  };

  const openCard = (item) => {
    if (item.link) { navigate(item.link); return; }
    const d = {};
    (item.fields || []).forEach((f) => { d[f.key] = valueOf(f); });
    setDraft(d);
    setFormError('');
    setActiveItem(item);
  };

  const save = async (e) => {
    e.preventDefault();
    setFormError('');
    const payload = {};
    let adminOptions = { ...(settings.adminOptions || {}) };
    for (const f of activeItem.fields || []) {
      let v = draft[f.key];
      if (typeof v === 'string') v = v.trim();
      if (f.pattern && !f.pattern.test(v || '')) { setFormError(f.patternMsg); return; }
      if (f.key === 'datatables.pageLength') v = Number(v);
      if (f.top) payload[f.key] = v;
      else adminOptions = setPath(adminOptions, f.key, v);
    }
    payload.adminOptions = adminOptions;
    setSaving(true);
    try {
      await api.put('/settings', payload);
      setSettings({ ...settings, ...payload });
      if (activeItem.id === 'datatables') resetTableDefaults();
      showToast('success', `${activeItem.title} saved.`);
      setActiveItem(null);
    } catch (err) {
      setFormError(err.parsedMessage || err.message || 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  const runAction = async (action) => {
    setBusy(action);
    try {
      const res = action === 'test-email'
        ? await api.post('/admin-tools/email/test')
        : await api.post('/admin-tools/cache/clear');
      showToast('success', res.data?.message || 'Done.');
    } catch (err) {
      showToast('error', err?.response?.data?.message || err.parsedMessage || err.message || 'Failed.');
    } finally {
      setBusy('');
    }
  };

  const renderGrid = (items) => (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {items.map((item) => {
        const IconComp = item.icon;
        return (
          <button
            type="button"
            key={item.id}
            onClick={() => openCard(item)}
            className="text-left flex items-start gap-4 p-4 rounded-lg border border-slate-100 bg-white hover:border-slate-300 hover:shadow-2xs transition-all cursor-pointer group"
          >
            <div className="w-10 h-10 rounded-md bg-slate-50 border border-slate-100 flex items-center justify-center shrink-0 text-slate-400 group-hover:text-blue-600 group-hover:border-blue-200 transition-colors">
              <IconComp size={18} />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-[13px] text-slate-800 group-hover:text-blue-600 transition-colors leading-tight mb-1">{item.title}</h3>
              <p className="text-xs text-slate-400 leading-normal line-clamp-2">{item.description}</p>
            </div>
          </button>
        );
      })}
    </div>
  );

  const inputCls = 'w-full bg-white border border-slate-200 rounded-md px-3 py-2 text-xs text-slate-800 focus:outline-hidden focus:border-slate-400';

  return (
    <div className="max-w-7xl mx-auto pb-12">
      <div className="mb-4">
        <nav className="flex items-center gap-2 text-xs font-semibold tracking-wider text-slate-400 uppercase">
          <Link to="/admin" className="text-blue-600 hover:underline">DASHBOARD</Link>
          <span>/</span>
          <span className="text-blue-600 font-bold">SETTINGS</span>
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
          <h2 className="text-base font-semibold text-slate-800 mb-4 tracking-tight">Common</h2>
          {renderGrid(CARDS.common)}
        </div>
        <div className="pt-4 border-t border-slate-100">
          <h2 className="text-base font-semibold text-slate-800 mb-4 tracking-tight">Localization</h2>
          {renderGrid(CARDS.localization)}
        </div>
        <div className="pt-4 border-t border-slate-100">
          <h2 className="text-base font-semibold text-slate-800 mb-2 tracking-tight">Shop charges</h2>
          <p className="text-xs text-slate-500">
            GST, delivery and cash-on-delivery charges and seller commission are under{' '}
            <Link to="/admin/charges" className="text-blue-600 hover:underline">Charges &amp; Commission</Link>.
          </p>
        </div>
      </div>

      {activeItem && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-2xs flex items-center justify-center p-4" onClick={() => setActiveItem(null)}>
          <div className="bg-white rounded-lg border border-slate-200 shadow-xl max-w-lg w-full p-6 relative max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => setActiveItem(null)} className="absolute right-4 top-4 text-slate-400 hover:text-slate-600 p-1" aria-label="Close">
              <X size={18} />
            </button>
            <div className="flex items-center gap-3 mb-5 pb-3 border-b border-slate-100">
              <div className="w-9 h-9 rounded-md bg-blue-50 text-blue-600 flex items-center justify-center">
                <activeItem.icon size={18} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">{activeItem.title}</h3>
                <p className="text-xs text-slate-400">{activeItem.description}</p>
              </div>
            </div>

            {activeItem.info ? (
              info ? (
                <dl className="mb-4 divide-y divide-slate-100 border border-slate-100 rounded-md">
                  {activeItem.info(info).map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-3 px-3 py-2 text-xs">
                      <dt className="text-slate-500">{k}</dt>
                      <dd className="text-slate-800 font-medium text-right break-words">{String(v)}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="mb-4 text-xs text-slate-400">Loading server values…</p>
              )
            ) : null}

            {activeItem.note ? <p className="mb-4 text-[11px] text-slate-500">{activeItem.note}</p> : null}

            <form onSubmit={save} className="space-y-4">
              {(activeItem.fields || []).map((field) => (
                <div key={field.key}>
                  {field.type === 'bool' ? (
                    <label className="flex items-center gap-2 text-xs text-slate-800">
                      <input type="checkbox" checked={Boolean(draft[field.key])} onChange={(e) => setDraft({ ...draft, [field.key]: e.target.checked })} />
                      {field.label}
                    </label>
                  ) : (
                    <>
                      <label className="block text-xs font-medium text-slate-800 mb-1.5">{field.label}</label>
                      {field.type === 'select' ? (
                        <select value={draft[field.key]} onChange={(e) => setDraft({ ...draft, [field.key]: e.target.value })} className={inputCls}>
                          {field.options.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                        </select>
                      ) : field.type === 'textarea' ? (
                        <textarea rows={3} placeholder={field.placeholder} value={draft[field.key] ?? ''} onChange={(e) => setDraft({ ...draft, [field.key]: e.target.value })} className={inputCls} />
                      ) : (
                        <input type="text" placeholder={field.placeholder} value={draft[field.key] ?? ''} onChange={(e) => setDraft({ ...draft, [field.key]: e.target.value })} className={inputCls} />
                      )}
                    </>
                  )}
                </div>
              ))}

              {formError ? <p className="text-xs text-rose-600">{formError}</p> : null}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-4 border-t border-slate-100">
                {activeItem.linkTo ? (
                  <Link to={activeItem.linkTo.to} className="mr-auto text-xs text-blue-600 hover:underline">{activeItem.linkTo.label}</Link>
                ) : null}
                {activeItem.action ? (
                  <button
                    type="button"
                    disabled={busy === activeItem.action}
                    onClick={() => runAction(activeItem.action)}
                    className="px-4 py-2 text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-md inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    {activeItem.action === 'test-email' ? <Send size={13} /> : <RefreshCcw size={13} />}
                    {busy === activeItem.action ? 'Working…' : activeItem.action === 'test-email' ? 'Send test email to me' : 'Clear cache now'}
                  </button>
                ) : null}
                <button type="button" onClick={() => setActiveItem(null)} className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-md transition">
                  {activeItem.fields ? 'Cancel' : 'Close'}
                </button>
                {activeItem.fields ? (
                  <button type="submit" disabled={saving} className="px-5 py-2 text-xs font-medium bg-black hover:bg-neutral-800 text-white rounded-md shadow-xs transition disabled:opacity-50 inline-flex items-center gap-2">
                    {saving ? <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <Save size={13} />}
                    <span>{saving ? 'Saving...' : 'Save'}</span>
                  </button>
                ) : null}
              </div>
            </form>
          </div>
        </div>
      )}
      <AdminAiKeys />
    </div>
  );
};

export default AdminBotbleSettings;
