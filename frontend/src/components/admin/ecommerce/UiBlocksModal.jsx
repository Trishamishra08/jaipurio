import React, { useEffect, useMemo, useState } from 'react';
import { FiCode, FiSearch, FiX } from 'react-icons/fi';
import { uiBlocksList, blogCategoriesList } from '../../../utils/blogsApi';
import api from '../../../utils/api';
import { SUPPORTED_UI_BLOCKS, buildUiBlock, youtubeId } from '../../../utils/uiBlockShortcodes';

// What each block needs before it is inserted (no sample values: the admin enters real ones).
const FIELDS = {
  youtube: [{ name: 'url', label: 'YouTube link', placeholder: 'https://www.youtube.com/watch?v=…', required: true }],
  'google-map': [
    { name: 'address', label: 'Address or place', placeholder: 'Full address of the shop or place', required: true },
    { name: 'zoom', label: 'Zoom (3–20)', type: 'number', placeholder: '14' },
  ],
  gallery: [
    { name: 'images', label: 'Image links (one per line)', type: 'textarea', placeholder: 'https://…/photo1.jpg', required: true },
    { name: 'columns', label: 'Columns', type: 'select', options: ['2', '3', '4'] },
  ],
  ads: [{ name: 'key', label: 'Ad', type: 'ad', required: true }],
  'blog-posts': [
    { name: 'limit', label: 'How many posts', type: 'number', placeholder: '4' },
    { name: 'category', label: 'Category (optional)', type: 'blogCategory' },
  ],
};

const problemFor = (key, v) => {
  for (const fld of FIELDS[key] || []) {
    if (fld.required && !String(v[fld.name] || '').trim()) return `Please fill in: ${fld.label}`;
  }
  if (key === 'youtube' && !youtubeId(v.url)) return 'This is not a YouTube video link.';
  if (key === 'gallery' && !String(v.images || '').split(/\n|,/).some((x) => /^(https?:\/\/|\/)/.test(x.trim()))) {
    return 'Add at least one image link (starting with https:// or /).';
  }
  return '';
};

/**
 * Botble-style UI Blocks picker modal.
 * Fetches blocks from API and inserts selected markup into the editor.
 */
export default function UiBlocksModal({ open, onClose, onUse }) {
  const [blocks, setBlocks] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [formBlock, setFormBlock] = useState(null);
  const [values, setValues] = useState({});
  const [formError, setFormError] = useState('');
  const [ads, setAds] = useState([]);
  const [blogCats, setBlogCats] = useState([]);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const list = await uiBlocksList();
        if (!cancelled) {
          // Only blocks the storefront can show (others appeared as plain "[faq]" text).
          setBlocks((Array.isArray(list) ? list : []).filter((b) => SUPPORTED_UI_BLOCKS.includes(String(b.key))));
          setSelectedId(null);
          setSearch('');
          setFormBlock(null);
        }
      } catch (err) {
        if (!cancelled) {
          setBlocks([]);
          setError(err?.parsedMessage || err?.message || 'Failed to load UI blocks');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [open]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return blocks;
    return blocks.filter(
      (b) =>
        String(b.name || '')
          .toLowerCase()
          .includes(q) ||
        String(b.description || '')
          .toLowerCase()
          .includes(q) ||
        String(b.key || '')
          .toLowerCase()
          .includes(q)
    );
  }, [blocks, search]);

  const selected = filtered.find((b) => String(b.id || b._id) === String(selectedId));

  const useBlock = (block) => {
    if (!block?.key) return;
    setFormBlock(block);
    setValues(block.key === 'gallery' ? { columns: '3' } : {});
    setFormError('');
    if (block.key === 'ads' && !ads.length) {
      api.get('/ads').then((res) => {
        const d = res.data?.data ?? res.data;
        setAds((Array.isArray(d) ? d : []).filter((a) => a.shortcode));
      }).catch(() => setAds([]));
    }
    if (block.key === 'blog-posts' && !blogCats.length) {
      blogCategoriesList().then((d) => setBlogCats(Array.isArray(d) ? d : [])).catch(() => setBlogCats([]));
    }
  };

  const insert = () => {
    const problem = problemFor(formBlock.key, values);
    if (problem) {
      setFormError(problem);
      return;
    }
    onUse?.({ ...formBlock, markup: buildUiBlock(formBlock.key, values) });
    setFormBlock(null);
    onClose?.();
  };

  const field = (fld) => {
    const v = values[fld.name] ?? '';
    const set = (val) => { setValues((p) => ({ ...p, [fld.name]: val })); setFormError(''); };
    const cls = 'w-full border border-slate-300 rounded-md px-3 py-2 text-xs focus:outline-hidden focus:border-blue-500';
    if (fld.type === 'textarea') return <textarea rows={5} className={cls} value={v} placeholder={fld.placeholder} onChange={(e) => set(e.target.value)} />;
    if (fld.type === 'select') return <select className={cls} value={v} onChange={(e) => set(e.target.value)}>{fld.options.map((o) => <option key={o} value={o}>{o}</option>)}</select>;
    if (fld.type === 'ad') {
      return (
        <select className={cls} value={v} onChange={(e) => set(e.target.value)}>
          <option value="">{ads.length ? 'Choose an ad…' : 'No ads yet: add one in Admin → Ads'}</option>
          {ads.map((a) => <option key={a.shortcode} value={a.shortcode}>{a.name || a.title || a.shortcode} ({a.shortcode})</option>)}
        </select>
      );
    }
    if (fld.type === 'blogCategory') {
      return (
        <select className={cls} value={v} onChange={(e) => set(e.target.value)}>
          <option value="">All categories</option>
          {blogCats.map((c) => <option key={c._id || c.id} value={c.name || c.title}>{c.name || c.title}</option>)}
        </select>
      );
    }
    return <input type={fld.type || 'text'} className={cls} value={v} placeholder={fld.placeholder} onChange={(e) => set(e.target.value)} />;
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6">
      <button
        type="button"
        className="absolute inset-0 bg-slate-900/50"
        aria-label="Close overlay"
        onClick={onClose}
      />
      <div className="relative w-full max-w-5xl max-h-[90vh] bg-white rounded-md shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
          <h3 className="text-sm font-bold text-slate-800">UI Blocks</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-1"
            aria-label="Close"
          >
            <FiX size={18} />
          </button>
        </div>

        <div className="px-4 py-3 border-b border-slate-100">
          <div className="relative">
            <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search..."
              className="w-full border border-slate-300 rounded-md pl-9 pr-9 py-2 text-xs focus:outline-hidden focus:border-blue-500"
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
              >
                <FiX size={14} />
              </button>
            ) : null}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {formBlock ? (
            <div className="max-w-lg space-y-3">
              <p className="text-xs text-slate-600">
                <span className="font-bold text-slate-800">{formBlock.name}</span>: {formBlock.description}
              </p>
              {(FIELDS[formBlock.key] || []).map((fld) => (
                <label key={fld.name} className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-700">{fld.label}{fld.required ? ' *' : ''}</span>
                  {field(fld)}
                </label>
              ))}
              {formError ? <p className="text-xs text-rose-600">{formError}</p> : null}
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setFormBlock(null)} className="px-4 py-1.5 text-xs font-semibold border border-slate-300 rounded-md bg-white hover:bg-slate-50 text-slate-700">Back</button>
                <button type="button" onClick={insert} className="px-4 py-1.5 text-xs font-semibold rounded-md text-white bg-blue-600 hover:bg-blue-700">Insert</button>
              </div>
            </div>
          ) : loading ? (
            <div className="py-16 text-center text-sm text-slate-500">Loading blocks…</div>
          ) : error ? (
            <div className="py-8 text-center text-xs text-rose-600">{error}</div>
          ) : filtered.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-500">No UI blocks found</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {filtered.map((block) => {
                const id = String(block.id || block._id);
                const active = selectedId === id;
                return (
                  <div
                    key={id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedId(id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') setSelectedId(id);
                    }}
                    className={`border rounded-md overflow-hidden bg-white text-left transition cursor-pointer ${
                      active
                        ? 'border-blue-500 ring-1 ring-blue-200'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="aspect-4/3 bg-slate-100 flex items-center justify-center border-b border-slate-100">
                      {block.previewImage ? (
                        <img
                          src={block.previewImage}
                          alt={block.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-14 h-14 rotate-45 border-2 border-slate-300 bg-white flex items-center justify-center shadow-xs">
                          <FiCode className="-rotate-45 text-slate-400" size={22} />
                        </div>
                      )}
                    </div>
                    <div className="p-3 flex items-end justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 truncate">{block.name}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                          {block.description || block.name}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          useBlock(block);
                        }}
                        className="shrink-0 px-2.5 py-1 text-[11px] font-semibold border border-slate-300 rounded-sm bg-white hover:bg-slate-50 text-slate-700"
                      >
                        Use
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold border border-slate-300 rounded-md bg-white hover:bg-slate-50 text-slate-700"
          >
            Close
          </button>
          <button
            type="button"
            disabled={!selected}
            onClick={() => useBlock(selected)}
            className="px-4 py-1.5 text-xs font-semibold rounded-md text-white bg-slate-500 hover:bg-slate-600 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Use
          </button>
        </div>
      </div>
    </div>
  );
}
