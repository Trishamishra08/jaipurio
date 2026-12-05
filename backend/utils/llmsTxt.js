// /llms.txt from the database: live categories, published CMS pages and recent blog posts.
// Kept 10 minutes; any category/product/page/blog change empties it (services/contentEvents.js).
const { LIVE_PRODUCT } = require('./liveProduct');
const { categoriesForSitemap } = require('./sitemapCategories');

const TTL_MS = 10 * 60_000;
const SLUG = /^[A-Za-z0-9_-]{1,200}$/;
const oneLine = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

let cache = { text: '', at: 0 };

async function buildLlmsTxt(m, siteUrl) {
  const [cats, ids, names, pages, blogs] = await Promise.all([
    m.Category.find({ isActive: { $ne: false } }).select('title slug isActive').lean(),
    m.Product.distinct('categoryIds', LIVE_PRODUCT),
    m.Product.distinct('category', LIVE_PRODUCT),
    m.Page.find({ status: 'Published' }).select('name slug').sort({ name: 1 }).limit(50).lean(),
    m.Blog.find({ status: 'Published', 'seo.advanced.noIndex': { $ne: true } }).select('title slug').sort({ updatedAt: -1 }).limit(25).lean(),
  ]);
  const categories = categoriesForSitemap(cats, ids, names).filter((c) => SLUG.test(c.slug));
  const line = (text, path) => `- [${oneLine(text)}](${siteUrl}${path})`;
  return [
    '# Jaipurio',
    '',
    '> Jaipurio is an online bazaar for authentic handcrafted products from Jaipur and Rajasthan: marble idols and temples, terracotta and mitti pottery, home decor, jewellery and gifts, sold by verified artisans and sellers with pan-India delivery.',
    '',
    '## Main pages',
    `- [Home](${siteUrl}/): featured categories, deals and new arrivals`,
    `- [Shop](${siteUrl}/shop): full catalogue with category filters`,
    `- [Blog](${siteUrl}/blog): guides on Rajasthani crafts, care and gifting`,
    `- [Contact](${siteUrl}/contact): customer support`,
    '',
    ...(categories.length ? ['## Categories', ...categories.map((c) => line(c.title, `/product-categories/${c.slug}`)), ''] : []),
    ...(pages.length ? ['## Pages', ...pages.filter((p) => SLUG.test(p.slug || '')).map((p) => line(p.name, `/${p.slug}`)), ''] : []),
    ...(blogs.length ? ['## Recent guides', ...blogs.filter((b) => SLUG.test(b.slug || '')).map((b) => line(b.title, `/blog/${b.slug}`)), ''] : []),
    '## Sitemap',
    `- [XML sitemap](${siteUrl}/sitemap.xml): every product, category and blog post`,
    '',
  ].join('\n');
}

async function llmsTxt(m, siteUrl) {
  if (cache.text && Date.now() - cache.at < TTL_MS) return cache.text;
  const text = await buildLlmsTxt(m, siteUrl);
  cache = { text, at: Date.now() };
  return text;
}

const resetLlmsTxt = () => {
  cache = { text: '', at: 0 };
};

require('../services/contentEvents').onChange(({ type }) => {
  if (['product', 'category', 'page', 'blog', 'vendor'].includes(type)) resetLlmsTxt();
});

module.exports = { buildLlmsTxt, llmsTxt, resetLlmsTxt };
