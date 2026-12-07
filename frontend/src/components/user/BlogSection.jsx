import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../../utils/api';
import JharokhaBand from './JharokhaBand';
import { usePageSeo } from '../../utils/seo';

const PAGE_SIZE = 12;

const BlogSection = () => {
  usePageSeo({
    title: 'Jaipurio Blog: Rajasthani Craft Guides, Care Tips & Gifting Ideas',
    description: 'Read guides on marble idols, terracotta and mitti pottery, Rajasthani jewellery and home decor: how they are made, how to care for them and what to gift.',
    path: '/blog',
  });
  const [searchParams] = useSearchParams();
  const page = Math.max(1, parseInt(searchParams.get('page'), 10) || 1);
  const category = searchParams.get('category') || '';

  const [blogs, setBlogs] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    window.scrollTo(0, 0);
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    api
      .get('/blogs', { params: { page, limit: PAGE_SIZE, category: category || undefined } })
      .then((res) => {
        if (cancelled) return;
        const data = res.data?.data || {};
        setBlogs(data.blogs || []);
        setTotal(data.total || 0);
        setTotalPages(data.totalPages || 1);
      })
      .catch((err) => {
        if (cancelled) return;
        setBlogs([]);
        setLoadError(err?.parsedMessage || err?.message || 'Could not load the journal right now.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, category]);

  // Real links (href) so Google can follow every page of posts (Owner's Work #221, #319:
  // most posts were reachable only through a JavaScript button).
  const pageHref = (n) => {
    const params = new URLSearchParams(searchParams);
    if (n > 1) params.set('page', String(n));
    else params.delete('page');
    const q = params.toString();
    return q ? `/blog?${q}` : '/blog';
  };

  return (
    <div className="heritage-page pb-16">
      <JharokhaBand />
      <div className="blog-wrap">
        <div className="journal-hero">
          <span className="eyebrow">The Journal</span>
          <h1>{category || 'Craft stories & buying guides'}</h1>
          <p>How Jaipur’s marble, terracotta, jewellery, and textiles are made — and how to choose a piece you’ll keep.</p>
          {category ? (
            <Link to="/blog" className="text-xs font-semibold text-[#8B2E3A] hover:underline mt-2 inline-block">
              ← All journal posts
            </Link>
          ) : null}
        </div>

        {loading ? (
          <div className="text-center py-16 text-sm text-[#70452F]">Loading the journal…</div>
        ) : loadError ? (
          <div className="text-center py-16 text-sm text-red-600">{loadError}</div>
        ) : blogs.length === 0 ? (
          <div className="text-center py-16 text-sm text-[#70452F]">No journal posts published yet.</div>
        ) : (
          <>
            <div className="blog-grid">
              {blogs.map((blog) => (
                <Link key={blog._id || blog.id} to={`/blog/${blog.slug || blog._id || blog.id}`} className="blog-card">
                  <div className="blog-media"><img src={blog.image} alt={blog.title} loading="lazy" decoding="async" /></div>
                  <div className="blog-card-body">
                    <div className="blog-meta">{blog.category || 'Journal'} · {blog.readTime || '5 min'}</div>
                    <h4>{blog.title}</h4>
                    <p>{blog.excerpt}</p>
                  </div>
                </Link>
              ))}
            </div>

            {totalPages > 1 ? (
              <div className="flex items-center justify-center gap-1.5 mt-8">
                {page > 1 ? (
                  <Link
                    to={pageHref(page - 1)}
                    onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                    className="px-3 h-8 inline-flex items-center rounded-lg border border-[#E8E2D9] text-[#3F261B] text-[12px] font-semibold"
                  >
                    Prev
                  </Link>
                ) : (
                  <span className="px-3 h-8 inline-flex items-center rounded-lg border border-[#E8E2D9] text-[#3F261B] text-[12px] font-semibold opacity-30">Prev</span>
                )}
                <span className="text-[12px] text-[#70452F] px-2">
                  Page {page} of {totalPages} · {total} posts
                </span>
                {page < totalPages ? (
                  <Link
                    to={pageHref(page + 1)}
                    onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                    className="px-3 h-8 inline-flex items-center rounded-lg border border-[#E8E2D9] text-[#3F261B] text-[12px] font-semibold"
                  >
                    Next
                  </Link>
                ) : (
                  <span className="px-3 h-8 inline-flex items-center rounded-lg border border-[#E8E2D9] text-[#3F261B] text-[12px] font-semibold opacity-30">Next</span>
                )}
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
};

export default BlogSection;
