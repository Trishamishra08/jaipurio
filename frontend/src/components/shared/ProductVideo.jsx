import React, { useRef, useState } from 'react';
import api from '../../utils/api';
import { youtubeId } from '../../utils/uiBlockShortcodes';

const MAX_MB = 25; // same limit as the server's /upload route

/** Plays a product video: a YouTube link as an embed, an uploaded file with the browser player. */
export const ProductVideoPlayer = ({ url, title = 'Product video', className = '' }) => {
  if (!url) return null;
  const yt = youtubeId(url);
  return (
    <div className={`w-full aspect-video rounded-lg overflow-hidden bg-black ${className}`}>
      {yt ? (
        <iframe
          className="w-full h-full"
          src={`https://www.youtube-nocookie.com/embed/${yt}`}
          title={title}
          loading="lazy"
          allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      ) : (
        <video className="w-full h-full" src={url} controls preload="metadata" playsInline />
      )}
    </div>
  );
};

/**
 * "Product video" card for the seller and admin product editors: upload a video file
 * (MP4 / WEBM / MOV, up to 25 MB) or paste a YouTube link. Saved in product.video.
 */
const ProductVideoField = ({ value, onChange }) => {
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [link, setLink] = useState('');

  const upload = async (file) => {
    if (!file) return;
    setError('');
    if (!/^video\//.test(file.type)) {
      setError('Please choose a video file (MP4, WEBM or MOV).');
      return;
    }
    if (file.size > MAX_MB * 1024 * 1024) {
      setError(`The video is larger than ${MAX_MB} MB. Use a shorter clip, or upload it to YouTube and paste the link.`);
      return;
    }
    const form = new FormData();
    form.append('documents', file);
    setUploading(true);
    try {
      const res = await api.post('/upload', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 300000 });
      const url = Array.isArray(res.data?.data) ? res.data.data[0] : '';
      if (!url) throw new Error(res.data?.message || 'Upload failed');
      onChange(url);
    } catch (err) {
      setError(`Video upload failed: ${err?.parsedMessage || err?.message || 'please try again'}`);
    } finally {
      setUploading(false);
    }
  };

  const addLink = () => {
    const url = link.trim();
    if (!url) return;
    if (!youtubeId(url) && !/^https:\/\/\S+\.(mp4|webm|mov)(\?\S*)?$/i.test(url)) {
      setError('Paste a YouTube link, or a direct https link to an MP4 / WEBM / MOV file.');
      return;
    }
    setError('');
    setLink('');
    onChange(url);
  };

  return (
    <div className="bg-white p-4 sm:p-5 rounded-md border border-slate-200 shadow-2xs space-y-3">
      <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Product video</h4>
      {value ? (
        <div className="space-y-2">
          <ProductVideoPlayer url={value} className="max-w-md" />
          <div className="flex items-center gap-3 text-xs">
            <a href={value} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline truncate max-w-[16rem]">{value}</a>
            <button type="button" onClick={() => onChange('')} className="text-red-600 hover:underline font-medium shrink-0">Remove</button>
          </div>
        </div>
      ) : (
        <p className="text-[11px] text-slate-500">No video yet. Shoppers see it on the product page.</p>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        className="hidden"
        onChange={(e) => {
          upload(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-md bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-60"
        >
          {uploading ? 'Uploading…' : value ? 'Replace with a file' : 'Upload video'}
        </button>
        <span className="text-[11px] text-slate-400">or</span>
        <input
          type="url"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="YouTube link"
          className="flex-1 min-w-[10rem] border border-slate-300 rounded-md px-2.5 py-1.5 text-xs focus:outline-hidden focus:border-blue-500"
        />
        <button type="button" onClick={addLink} className="px-3 py-1.5 text-xs font-semibold rounded-md text-white bg-blue-600 hover:bg-blue-700">
          Add
        </button>
      </div>
      <p className="text-[11px] text-slate-400">MP4, WEBM or MOV up to {MAX_MB} MB.</p>
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
    </div>
  );
};

export default ProductVideoField;
