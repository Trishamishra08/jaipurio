import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AdSlot from './AdSlot';
import api from '../../utils/api';
import { splitUiBlocks, youtubeId } from '../../utils/uiBlockShortcodes';

/**
 * Content HTML (products, blog posts, pages) with the admin's UI Blocks turned into real
 * content: [youtube], [google-map], [gallery], [ads key], [blog-posts]. A block with missing
 * or wrong values shows nothing, never placeholder text.
 */
const YouTubeBlock = ({ url, title }) => {
  const id = youtubeId(url);
  if (!id) return null;
  return (
    <div className="my-4 w-full max-w-3xl aspect-video rounded-lg overflow-hidden bg-black">
      <iframe
        className="w-full h-full"
        src={`https://www.youtube-nocookie.com/embed/${id}`}
        title={title || 'YouTube video'}
        loading="lazy"
        allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
      />
    </div>
  );
};

const MapBlock = ({ address, zoom }) => {
  if (!address) return null;
  const z = Math.min(Math.max(parseInt(zoom, 10) || 14, 3), 20);
  return (
    <div className="my-4 w-full max-w-3xl aspect-video rounded-lg overflow-hidden border border-[#E8E2D9]">
      <iframe
        className="w-full h-full"
        src={`https://maps.google.com/maps?q=${encodeURIComponent(address)}&z=${z}&output=embed`}
        title={`Map: ${address}`}
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
      />
    </div>
  );
};

const GalleryBlock = ({ images, columns }) => {
  const list = String(images || '')
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter((s) => /^(https?:\/\/|\/)/.test(s));
  if (!list.length) return null;
  const cols = Math.min(Math.max(parseInt(columns, 10) || 3, 1), 4);
  const grid = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-2 sm:grid-cols-3', 4: 'grid-cols-2 sm:grid-cols-4' }[cols];
  return (
    <div className={`my-4 grid ${grid} gap-2`}>
      {list.map((src) => (
        <img key={src} src={src} alt="" loading="lazy" className="w-full aspect-square object-cover rounded-md border border-[#E8E2D9]" />
      ))}
    </div>
  );
};

const BlogPostsBlock = ({ limit, category }) => {
  const [posts, setPosts] = useState([]);
  useEffect(() => {
    let off = false;
    const n = Math.min(Math.max(parseInt(limit, 10) || 4, 1), 12);
    api
      .get('/blogs', { params: { limit: n, ...(category ? { category } : {}) } })
      .then((res) => {
        const d = res.data?.data ?? res.data;
        if (!off) setPosts(Array.isArray(d?.blogs) ? d.blogs : Array.isArray(d) ? d : []);
      })
      .catch(() => !off && setPosts([]));
    return () => {
      off = true;
    };
  }, [limit, category]);
  if (!posts.length) return null;
  return (
    <div className="my-4 grid grid-cols-1 sm:grid-cols-2 gap-3 not-prose">
      {posts.map((p) => (
        <Link key={p.id || p._id} to={`/blog/${p.slug || p.id || p._id}`} className="flex gap-3 rounded-lg border border-[#E8E2D9] bg-white p-2 hover:shadow-sm">
          {p.image ? <img src={p.image} alt="" loading="lazy" className="w-20 h-20 shrink-0 rounded object-cover" /> : null}
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-[#3F261B] line-clamp-2">{p.title}</span>
            {p.excerpt ? <span className="block text-xs text-[#806653] mt-1 line-clamp-2">{p.excerpt}</span> : null}
          </span>
        </Link>
      ))}
    </div>
  );
};

const Block = ({ k, attrs }) => {
  if (k === 'youtube') return <YouTubeBlock url={attrs.url} title={attrs.title} />;
  if (k === 'google-map') return <MapBlock address={attrs.address} zoom={attrs.zoom} />;
  if (k === 'gallery') return <GalleryBlock images={attrs.images} columns={attrs.columns} />;
  if (k === 'ads') return attrs.key ? <AdSlot code={attrs.key} /> : null;
  if (k === 'blog-posts') return <BlogPostsBlock limit={attrs.limit} category={attrs.category} />;
  return null;
};

const RichContent = ({ html = '', className, as: Wrapper = 'div', ...rest }) => {
  const parts = splitUiBlocks(html);
  if (!parts.some((p) => p.type === 'block')) {
    return <Wrapper className={className} {...rest} dangerouslySetInnerHTML={{ __html: html }} />;
  }
  return (
    <Wrapper className={className} {...rest}>
      {parts.map((p, i) =>
        p.type === 'block' ? (
          <Block key={`b-${i}`} k={p.key} attrs={p.attrs} />
        ) : (
          <div key={`h-${i}`} className="contents" dangerouslySetInnerHTML={{ __html: p.value }} />
        )
      )}
    </Wrapper>
  );
};

export default RichContent;
