import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import api from '../../utils/api';
import { sanitize, CONTENT_CLASSES } from '../user/CmsPage';

/**
 * Shows a legal page (Admin → Pages) in a popup over a form, so reading the terms
 * never navigates away and the form keeps everything typed so far.
 */
const LegalPageModal = ({ slug, onClose }) => {
  const [page, setPage] = useState(null);
  const [state, setState] = useState('loading'); // loading | ready | missing

  useEffect(() => {
    if (!slug) return undefined;
    let cancelled = false;
    setState('loading');
    api
      .get(`/pages/public/slug/${encodeURIComponent(slug)}`)
      .then((res) => {
        if (cancelled) return;
        const found = res.data?.data || null;
        setPage(found);
        setState(found ? 'ready' : 'missing');
      })
      .catch(() => !cancelled && setState('missing'));
    return () => {
      cancelled = true;
    };
  }, [slug]);

  useEffect(() => {
    if (!slug) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [slug, onClose]);

  if (!slug) return null;

  return (
    <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={page?.name || 'Terms'}
        className="w-full sm:max-w-2xl max-h-[85dvh] flex flex-col bg-white rounded-t-2xl sm:rounded-2xl shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-gray-100">
          <h2 className="font-playfair text-lg font-semibold text-[#3F261B] truncate">{page?.name || 'Terms'}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-full text-gray-500 hover:bg-gray-100">
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6 py-3" data-lenis-prevent="true">
          {state === 'loading' && (
            <div className="space-y-3 py-2">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="h-4 bg-[#F7F0E6] rounded animate-pulse" />
              ))}
            </div>
          )}
          {state === 'missing' && <p className="py-6 text-center text-sm text-gray-500">This page could not be loaded. Please try again.</p>}
          {state === 'ready' && (
            <div className={CONTENT_CLASSES} dangerouslySetInnerHTML={{ __html: sanitize(page.content) }} />
          )}
        </div>
        <div className="px-4 py-3 border-t border-gray-100 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)]">
          <button type="button" onClick={onClose} className="w-full rounded-xl bg-[#6F241D] py-2.5 text-xs font-bold text-white hover:bg-[#4E271D]">
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default LegalPageModal;
