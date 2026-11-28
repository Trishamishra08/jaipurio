import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { breadcrumbSchema, absoluteUrl, usePageSeo } from '../../utils/seo';
import NotFound from './NotFound';
import api from '../../utils/api';
import { productPath } from '../../utils/storefrontProduct';
import { useShop } from '../../context/ShopContext';
import { getWhatsAppHref } from '../../utils/whatsapp';
import JharokhaBand from './JharokhaBand';
import ContentWithAds from '../shared/ContentWithAds';

// Generic FAQs used only when a post has none of its own.
const DEFAULT_FAQS = [
  { question: 'How do I know it is handmade?', answer: 'Ask for the workshop name, look at weight and irregular detail, and avoid perfectly identical “stone” that feels light.' },
  { question: 'Do you ship outside Jaipur?', answer: 'Yes. Dispatch is typically 3–5 days; delivery depends on destination.' },
  { question: 'What if it arrives damaged?', answer: 'Use the 7-day window for manufacturing or transit issues and share photos with support.' },
  { question: 'Can I get a custom size?', answer: 'Message us on WhatsApp with your space and we will suggest a commission or a stock size that fits.' },
];

const slugifyHeading = (text) =>
  String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60) || 'section';

/** Give every h2/h3 in the post an id and return the contents list built from them. */
const withHeadingAnchors = (html) => {
  if (typeof window === 'undefined' || !html) return { html, toc: [] };
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  const used = new Set();
  const toc = [];
  root.querySelectorAll('h2, h3').forEach((h) => {
    const text = h.textContent.trim();
    if (!text) return;
    let id = h.id || slugifyHeading(text);
    for (let n = 2; used.has(id); n += 1) id = `${slugifyHeading(text)}-${n}`;
    used.add(id);
    h.id = id;
    toc.push({ id, text, level: h.tagName === 'H3' ? 3 : 2 });
  });
  return { html: root.innerHTML, toc };
};

const BlogDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { products } = useShop();
  const [blog, setBlog] = useState(null);
  const [loadState, setLoadState] = useState('loading'); // loading | ready | error
  const [morePosts, setMorePosts] = useState([]);
  const [relatedProducts, setRelatedProducts] = useState([]);
  const [openFaq, setOpenFaq] = useState(0);
  const [readPct, setReadPct] = useState(0);

  useEffect(() => {
    window.scrollTo(0, 0);
    let cancelled = false;
    setLoadState('loading');
    api.get(`/blogs/${id}`)
      .then((res) => {
        if (cancelled) return;
        const row = res.data?.data?.blog;
        if (row) {
          setBlog(row);
          setLoadState('ready');
        } else {
          setLoadState('error');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        // The server found a clearly matching live article for an old slug: go there.
        const suggestion = err?.response?.status === 404 ? err.response.data?.suggestion : null;
        if (suggestion && suggestion !== id) {
          navigate(`/blog/${suggestion}`, { replace: true });
          return;
        }
        setLoadState('error');
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  // Recommended reads — same category/tags as this post, ranked server-side
  // (see getRelatedBlogs in backend/controllers/blogController.js), not just
  // "whatever's newest".
  useEffect(() => {
    if (!blog) return undefined;
    let cancelled = false;
    api
      .get('/blogs/related', {
        params: {
          category: blog.category || '',
          tags: (blog.tags || []).join(','),
          excludeId: blog._id,
          limit: 3,
        },
      })
      .then((res) => {
        if (cancelled) return;
        setMorePosts(res.data?.data || []);
      })
      .catch(() => {
        if (!cancelled) setMorePosts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [blog]);

  // Products mentioned — same category/tags as this post, so "Shop pieces
  // from this guide" actually matches what the guide is about.
  useEffect(() => {
    if (!blog) return undefined;
    let cancelled = false;
    api
      .get('/products', {
        params: {
          // Blog categories and product categories are different taxonomies
          // (e.g. "Buying Guides" vs "Matkas"), so tags — not category — are
          // the shared vocabulary worth filtering on here.
          tags: (blog.tags || []).join(',') || undefined,
          sort: 'popular',
          limit: 4,
        },
      })
      .then((res) => {
        if (cancelled) return;
        const rows = res.data?.data?.products || [];
        setRelatedProducts(rows.length ? rows : products.slice(0, 4));
      })
      .catch(() => {
        if (!cancelled) setRelatedProducts(products.slice(0, 4));
      });
    return () => {
      cancelled = true;
    };
  }, [blog, products]);

  useEffect(() => {
    const onScroll = () => {
      const el = document.documentElement;
      const max = el.scrollHeight - el.clientHeight;
      setReadPct(max > 0 ? Math.min(100, Math.round((el.scrollTop / max) * 100)) : 0);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const title = blog?.title || '';
  const excerpt = blog?.excerpt || '';
  const image = blog?.image || '';
  const category = blog?.category || '';
  const shareUrl = typeof window !== 'undefined' ? window.location.href : '';
  const shareText = encodeURIComponent(`${title} ${shareUrl}`);
  const hasCmsBody = blog?.content && String(blog.content).length > 80;
  // Post body with heading anchors + the "In this guide" list built from them
  const body = useMemo(
    () => (hasCmsBody ? withHeadingAnchors(String(blog.content).replace(/\n/g, '<br/>')) : { html: '', toc: [] }),
    [hasCmsBody, blog?.content]
  );
  const quickAnswer = blog?.quickAnswer || {};
  const qaPoints = (quickAnswer.points || []).filter(Boolean);
  const showQuickAnswer = Boolean(quickAnswer.heading || quickAnswer.summary || qaPoints.length);
  const keyTakeaways = (blog?.keyTakeaways || []).filter(Boolean);
  const postFaqs = (blog?.faqs || []).filter((f) => f.question?.trim() && f.answer?.trim());
  const faqs = postFaqs.length ? postFaqs : DEFAULT_FAQS;
  const keywords = (blog?.tags || []).filter(Boolean);

  // Old /blog/<mongo id> links move to the readable /blog/<slug> address.
  useEffect(() => {
    if (blog?.slug && id !== blog.slug) navigate(`/blog/${blog.slug}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blog?.slug]);

  const blogPath = blog ? `/blog/${blog.slug || blog._id || blog.id}` : undefined;
  usePageSeo({
    ready: loadState === 'ready' && !!blog,
    title: blog?.seo?.general?.metaTitle || blog?.seoTitle || title,
    description: blog?.seo?.general?.metaDescription || blog?.seoDescription || excerpt || blog?.content,
    path: blogPath,
    image,
    type: 'article',
    jsonLd: blog
      ? [
          {
            '@context': 'https://schema.org',
            '@type': 'BlogPosting',
            headline: title,
            image: image ? [absoluteUrl(image)] : undefined,
            datePublished: blog.createdAt || undefined,
            dateModified: blog.updatedAt || blog.createdAt || undefined,
            author: { '@type': 'Organization', name: blog.author || 'Jaipurio' },
            publisher: { '@type': 'Organization', name: 'Jaipurio', logo: { '@type': 'ImageObject', url: absoluteUrl('/jaipurio_logo.png') } },
            mainEntityOfPage: absoluteUrl(blogPath),
          },
          breadcrumbSchema([
            { name: 'Home', path: '/home' },
            { name: 'Blog', path: '/blog' },
            { name: title, path: blogPath },
          ]),
        ]
      : null,
  });

  if (loadState === 'loading') {
    return (
      <div className="heritage-page pb-16">
        <JharokhaBand />
        <div className="blog-wrap py-20 text-center text-sm text-[#70452F]">Loading article…</div>
      </div>
    );
  }

  if (loadState === 'error') {
    return <NotFound title="Article not found" message="This article has moved or no longer exists." />;
  }
  if (!blog) {
    return (
      <div className="heritage-page pb-16">
        <JharokhaBand />
        <div className="blog-wrap py-20 text-center">
          <p className="text-sm text-red-600 mb-3">This article couldn't be found.</p>
          <Link to="/blog" className="btn-mid">Back to the journal</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="heritage-page pb-16">
      <JharokhaBand />
      <div className="blog-wrap">
        <div className="breadcrumb" style={{ padding: '16px 0 20px' }}>
          <Link to="/home">Home</Link><span>/</span>
          <Link to="/blog">Blog</Link><span>/</span>
          {title}
        </div>
        <div className="art-tags">
          <Link to="/shop" className="art-tag">{category}</Link>
          <Link to="/blog" className="art-tag">Buying Guide</Link>
          <Link to="/shop" className="art-tag">Jaipur crafts</Link>
          <Link to="/shop" className="art-tag">Home Decor</Link>
        </div>
        <h1 className="art-h1">{title}</h1>
        <p className="art-intro">{excerpt}</p>
        <div className="art-byline">
          <div className="art-author">
            <div className="art-avatar">JE</div>
            <div>
              <div className="art-author-name">{blog.author || 'Jaipurio Editorial'}</div>
              <div className="art-author-sub">{blog.date || new Date(blog.createdAt || Date.now()).toLocaleDateString('en-IN')} · {blog.readTime || '8 min read'}</div>
            </div>
          </div>
          <div className="art-share">
            <span>Share:</span>
            <a href={`https://wa.me/?text=${shareText}`} aria-label="Share on WhatsApp">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M21 11.5a8.5 8.5 0 01-12.4 7.6L3 21l1.9-5.6A8.5 8.5 0 1121 11.5z" /></svg>
            </a>
            <a href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`} aria-label="Share on Facebook" target="_blank" rel="noreferrer">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M15 8h3V4h-3a5 5 0 00-5 5v3H7v4h3v8h4v-8h3l1-4h-4V9a1 1 0 011-1z" /></svg>
            </a>
            <button type="button" aria-label="Copy link" onClick={() => navigator.clipboard?.writeText(shareUrl)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M10 13a5 5 0 007 0l3-3a5 5 0 00-7-7l-1 1M14 11a5 5 0 00-7 0l-3 3a5 5 0 007 7l1-1" /></svg>
            </button>
          </div>
        </div>
        <div className="art-hero-img"><img src={image} alt={title} loading="eager" decoding="async" fetchpriority="high" /></div>

        <div className="article-layout">
          <div>
            {showQuickAnswer && (
              <div className="quick-answer">
                <span className="eyebrow">Quick Answer</span>
                {quickAnswer.heading && <h2>{quickAnswer.heading}</h2>}
                {quickAnswer.summary && <p>{quickAnswer.summary}</p>}
                {qaPoints.length > 0 && (
                  <ul>
                    {qaPoints.map((point, i) => (
                      <li key={`qa-${i}`}>{point}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {keyTakeaways.length > 0 && (
              <div className="takeaways">
                <h3>Key Takeaways</h3>
                <ul>
                  {keyTakeaways.map((point, i) => (
                    <li key={`kt-${i}`}>{point}</li>
                  ))}
                </ul>
              </div>
            )}
            {hasCmsBody ? (
              body.toc.length > 0 && (
                <div className="toc-box">
                  <h3>In this guide</h3>
                  <ol>
                    {body.toc.map((item) => (
                      <li key={item.id} style={item.level === 3 ? { marginLeft: 14 } : undefined}>
                        <a href={`#${item.id}`}>{item.text}</a>
                      </li>
                    ))}
                  </ol>
                </div>
              )
            ) : (
              <div className="toc-box">
                <h3>In this guide</h3>
                <ol>
                  <li><a href="#quality">Material quality</a></li>
                  <li><a href="#size">Choosing size</a></li>
                  <li><a href="#placement">Where to place it</a></li>
                  <li><a href="#genuine">Handmade vs mass-produced</a></li>
                  <li><a href="#care">Care</a></li>
                </ol>
              </div>
            )}
            <div className="art-body">
              {hasCmsBody ? (
                <ContentWithAds html={body.html} />
              ) : (
                <>
                  <h2 id="quality">Material quality</h2>
                  <p>Not every piece sold as handmade is made the same way. Ask whether it is single-block stone, kiln-fired clay, or a composite. Weight, coolness to the touch, and irregular veining or brushwork are useful checks.</p>
                  <p>Genuine material develops a patina and holds its finish. Composite and resin tend to yellow, chip at the edges, and lose shine — especially with oil, ghee, or incense in daily use.</p>
                  <h2 id="size">Choosing the right size</h2>
                  <p>Measure the shelf or floor first, then pick the size. A common mistake is under-sizing a large room so even a well-made piece looks like an afterthought.</p>
                  <table>
                    <thead><tr><th>Setting</th><th>Typical size</th><th>Weight</th></tr></thead>
                    <tbody>
                      <tr><td>Home shelf / mandir</td><td>Small to 12 inch</td><td>~6.5 kg</td></tr>
                      <tr><td>Entry or living console</td><td>18 inch</td><td>~14 kg</td></tr>
                      <tr><td>Statement foyer</td><td>24 inch and above</td><td>~26 kg</td></tr>
                    </tbody>
                  </table>
                  <h2 id="placement">Where to place it</h2>
                  <p>Vastu tradition often recommends a Ganesha facing the main entrance, or the northeast of a room, facing inward rather than toward an exit. Treat this as a guideline and adapt it to the actual layout of the home.</p>
                  <h2 id="genuine">Handmade vs mass-produced</h2>
                  <ul>
                    <li><strong>Weight.</strong> Genuine stone or terracotta is heavier than resin of the same size.</li>
                    <li><strong>Veining / brushwork.</strong> Real material shows irregular detail. Perfectly uniform white with no variation is often composite.</li>
                    <li><strong>Touch.</strong> Marble stays cool; resin warms quickly.</li>
                    <li><strong>Named house.</strong> A seller who can name the workshop is a better sign than “handmade” alone.</li>
                  </ul>
                  <h2 id="care">Care</h2>
                  <p>Dust with a soft cloth. Keep acids away from marble. Terracotta cooking ware should be seasoned as the artisan recommends.</p>
                </>
              )}
            </div>
            <div className="mid-cta">
              <div>
                <span className="eyebrow" style={{ color: '#D8B978' }}>Apply this next</span>
                <h3>Shop pieces from this guide</h3>
                <p>Handmade Jaipur crafts with the same checks described above.</p>
              </div>
              <Link to="/shop" className="btn-mid">Shop the bazaar</Link>
            </div>
            <div>
              <h2 style={{ fontSize: 24, marginBottom: 18 }}>Frequently asked questions</h2>
              {faqs.map(({ question: q, answer: a }, i) => (
                <div key={q} className={`art-faq-item ${openFaq === i ? 'open' : ''}`}>
                  <button type="button" className="art-faq-head" onClick={() => setOpenFaq(openFaq === i ? -1 : i)}>
                    {q} <span>+</span>
                  </button>
                  <div className="art-faq-panel"><div className="art-faq-panel-inner">{a}</div></div>
                </div>
              ))}
            </div>
            {keywords.length > 0 && (
            <div style={{ marginTop: 36 }}>
              <h3 style={{ fontSize: 13, fontFamily: 'Space Mono, monospace', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--brass)', marginBottom: 12 }}>Related keywords</h3>
              <div className="kw-cloud">
                {keywords.map((kw) => (
                  <span key={kw} className="kw-chip">{kw}</span>
                ))}
              </div>
            </div>
            )}
          </div>
          <aside className="art-sidebar">
            <div className="sb-card">
              <h4>Reading Progress</h4>
              <div className="sb-progress"><div className="sb-progress-fill" style={{ width: `${readPct}%` }} /></div>
              <div className="sb-note">{readPct}% read</div>
            </div>
            <div className="sb-card">
              <h4>Shop this guide</h4>
              {relatedProducts.slice(0, 2).map((p) => (
                <Link key={p._id} to={productPath(p)} className="sb-product">
                  <img src={p.image} alt="" loading="lazy" decoding="async" />
                  <div>
                    <div className="sb-product-name">{p.name}</div>
                    <div className="sb-product-price">₹{Number(p.price).toLocaleString('en-IN')}</div>
                  </div>
                </Link>
              ))}
              <Link to="/shop" className="sb-cta-btn">View products</Link>
            </div>
            <div className="sb-card">
              <h4>Need help choosing?</h4>
              <p style={{ fontSize: 12.5, color: 'var(--ink-soft)', lineHeight: 1.6, marginBottom: 12 }}>Message us with your space and budget.</p>
              <a href={getWhatsAppHref(`Hi, I need help choosing after reading: ${title}`)} className="sb-cta-btn" style={{ background: '#25D366' }}>Chat on WhatsApp</a>
            </div>
          </aside>
        </div>
      </div>

      <section className="blog-section" style={{ background: 'var(--marble-deep)' }}>
        <div className="blog-wrap">
          <div className="blog-section-head"><span className="eyebrow">Keep exploring</span><h2>Browse related categories</h2></div>
          <div className="cat-suggest-grid">
            {(blog.categories?.length ? blog.categories : [category].filter(Boolean)).map((label) => (
              <Link key={label} to={`/blog?category=${encodeURIComponent(label)}`} className="cat-suggest-card">
                <strong>{label}</strong><span>Read more guides</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="blog-section">
        <div className="blog-wrap">
          <div className="blog-section-head"><span className="eyebrow">From this guide</span><h2 style={{ fontSize: 22 }}>Products mentioned</h2></div>
          <div className="rel-prod-grid">
            {relatedProducts.map((p) => (
              <Link key={p._id} to={productPath(p)} className="rel-prod-card">
                <div className="rel-prod-media"><img src={p.image} alt={p.name} loading="lazy" decoding="async" /></div>
                <div className="rel-prod-body"><h5>{p.name}</h5><span className="price">₹{Number(p.price).toLocaleString('en-IN')}</span></div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="blog-section" style={{ background: 'var(--marble-deep)' }}>
        <div className="blog-wrap">
          <div className="blog-newsletter">
            <h3>More guides like this, monthly</h3>
            <p>Buying guides and artisan stories — straight to your inbox.</p>
            <form className="bn-form" onSubmit={(e) => e.preventDefault()}>
              <input type="email" placeholder="you@email.com" />
              <button type="submit">Subscribe</button>
            </form>
          </div>
        </div>
      </section>

      <section className="blog-section">
        <div className="blog-wrap">
          <div className="blog-section-head"><span className="eyebrow">Recommended reads</span><h2>More from the journal</h2></div>
          <div className="rel-art-grid">
            {morePosts.map((post) => (
              <Link key={post._id} to={`/blog/${post.slug || post._id}`} className="article-card">
                <div className="article-media"><img src={post.image} alt="" loading="lazy" decoding="async" /></div>
                <div className="article-body">
                  <div className="article-meta">{post.category}</div>
                  <h4>{post.title}</h4>
                  <p>{post.excerpt}</p>
                  <span className="article-read">Read more →</span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};

export default BlogDetail;
