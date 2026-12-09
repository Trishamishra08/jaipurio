import React, { useState } from 'react';
import { shortId } from '../../utils/shortId';

/**
 * Short, readable record id ("#9F2A1C"). Hover shows the full id; click copies it.
 * Used in every admin/seller list so ids look the same everywhere and can be searched.
 */
const IdChip = ({ id, className = '' }) => {
  const [copied, setCopied] = useState(false);
  if (id == null || id === '') return <span className="text-slate-300">—</span>;
  const full = String(id);
  const copy = async (e) => {
    e.stopPropagation();
    e.preventDefault();
    try {
      await navigator.clipboard.writeText(full);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* clipboard blocked: the full id is still in the tooltip */
    }
  };
  return (
    <button
      type="button"
      onClick={copy}
      title={`${full} (click to copy)`}
      className={`inline-flex items-center font-mono text-[11px] font-semibold tracking-wide text-slate-600 bg-slate-100 hover:bg-slate-200 rounded px-1.5 py-0.5 whitespace-nowrap ${className}`}
    >
      {copied ? 'Copied' : `#${shortId(full)}`}
    </button>
  );
};

export default IdChip;
