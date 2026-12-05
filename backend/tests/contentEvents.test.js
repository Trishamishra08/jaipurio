// One write goes live everywhere: cache keys and invalidation, slug-change redirects,
// blocked vendors, IndexNow (production only), redirect lookup, noindex records,
// ratings from reviews and the owner's network-link cleanup. Redis off, no Mongo.
process.env.REDIS_ENABLED = 'false';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const mongoose = require('mongoose');

const { cachePublic, catalogKey, requestKeyPart, invalidateCatalog } = require('../utils/cache');
const { cacheGet } = require('../config/redis');
const contentEvents = require('../services/contentEvents');
const indexNow = require('../services/indexNow');
const redirects = require('../services/redirects');
const { LIVE_PRODUCT, isLiveProduct, lockLiveSlug } = require('../utils/liveProduct');
const { stripNetworkLinks, cleanBlog } = require('../utils/stripNetworkLinks');
const { renderShell } = require('../utils/seoShell');
const shellRoutes = require('../routes/seoShellRoutes');
const { pageFor } = shellRoutes;

// ---- helpers ---------------------------------------------------------------------------
const runCached = (name, { params = {}, query = {} }, body) =>
  new Promise((resolve) => {
    const req = { method: 'GET', params, query };
    const headers = {};
    const res = {
      statusCode: 200,
      set: (k, v) => {
        headers[k] = v;
        return res;
      },
      get: (k) => headers[k],
      status: () => res,
      json: (b) => resolve({ body: b, headers }),
    };
    cachePublic(name, 60)(req, res, () => res.json(body));
  });

const query = (value) => {
  const q = { select: () => q, sort: () => q, limit: () => q, lean: async () => value };
  return q;
};
const SHELL = '<!doctype html><html lang="en"><head><title>Jaipurio</title><meta name="description" content="d" /></head><body><div id="root"></div></body></html>';
const tick = () => new Promise((r) => setTimeout(r, 30));

// ---- P1 / P5 cache ---------------------------------------------------------------------
test('cache key: /blogs/slug/a and /blogs/slug/b get different keys and different answers', async () => {
  assert.notEqual(requestKeyPart({ params: { slug: 'a' }, query: {} }), requestKeyPart({ params: { slug: 'b' }, query: {} }));
  assert.notEqual(requestKeyPart({ params: { id: 'x' }, query: { page: '2' } }), requestKeyPart({ params: { id: 'x' }, query: { page: '3' } }));

  const a = await runCached('blogs', { params: { slug: 'post-a' } }, { success: true, data: { blog: { slug: 'post-a' } } });
  const b = await runCached('blogs', { params: { slug: 'post-b' } }, { success: true, data: { blog: { slug: 'post-b' } } });
  assert.equal(a.body.data.blog.slug, 'post-a');
  assert.equal(b.body.data.blog.slug, 'post-b', 'second post must not get the first one from cache');
  const again = await runCached('blogs', { params: { slug: 'post-a' } }, { success: true, data: { blog: { slug: 'WRONG' } } });
  assert.equal(again.headers['X-Cache'], 'HIT');
  assert.equal(again.body.data.blog.slug, 'post-a');
});

test('invalidateCatalog clears every variant and the dependent lists', async () => {
  await runCached('blogs', { params: { slug: 'v1' } }, { success: true, n: 1 });
  await runCached('blog-related', { query: { category: 'x' } }, { success: true, n: 2 });
  await runCached('product-related', { params: { id: 'p1' } }, { success: true, n: 3 });
  await runCached('product-categories', {}, { success: true, n: 4 });
  const k1 = catalogKey('blogs', requestKeyPart({ params: { slug: 'v1' }, query: {} }));
  const k2 = catalogKey('blog-related', requestKeyPart({ params: {}, query: { category: 'x' } }));
  const k3 = catalogKey('product-related', requestKeyPart({ params: { id: 'p1' }, query: {} }));
  const k4 = catalogKey('product-categories');
  assert.ok(await cacheGet(k1));
  assert.ok(await cacheGet(k3));

  await invalidateCatalog('blogs');
  assert.equal(await cacheGet(k1), null);
  assert.equal(await cacheGet(k2), null, 'blog-related is cleared with blogs');
  assert.ok(await cacheGet(k3), 'product caches untouched by a blog change');

  await invalidateCatalog('products');
  assert.equal(await cacheGet(k3), null);
  assert.equal(await cacheGet(k4), null);
});

// ---- P3 slug change -> Redirect ---------------------------------------------------------
function stubDeps() {
  const calls = { redirect: [], product: [], queued: [], invalidated: [] };
  const saved = { ...contentEvents.deps };
  Object.assign(contentEvents.deps, {
    invalidate: async (...n) => calls.invalidated.push(...n),
    Redirect: () => ({
      updateOne: async (...a) => calls.redirect.push(['updateOne', ...a]),
      updateMany: async (...a) => calls.redirect.push(['updateMany', ...a]),
      deleteOne: async (...a) => calls.redirect.push(['deleteOne', ...a]),
    }),
    Product: () => ({ updateMany: async (...a) => calls.product.push(a) }),
    Category: () => ({ findById: () => query({ slug: 'marble-idols' }) }),
    indexNow: () => ({ queue: (p) => (calls.queued.push(...p), true) }),
    redirects: () => ({ reset: () => {} }),
  });
  return { calls, restore: () => Object.assign(contentEvents.deps, saved) };
}

test('a live product whose slug changes gets a 301 from the old URL; drafts do not', async () => {
  const { calls, restore } = stubDeps();
  try {
    const before = { _id: 'p1', slug: 'old-ganesh', lifecycle: 'Published' };
    const doc = { _id: 'p1', slug: 'new-ganesh', lifecycle: 'Published', categoryRef: 'c1' };
    const done = await contentEvents.handle({ type: 'product', doc, before, action: 'update' });
    assert.deepEqual(done.redirect, { from: '/products/old-ganesh', to: '/products/new-ganesh' });
    const [op, filter, update, opts] = calls.redirect[0];
    assert.equal(op, 'updateOne');
    assert.deepEqual(filter, { from: '/products/old-ganesh' });
    assert.deepEqual(update.$set, { to: '/products/new-ganesh', type: '301', status: 'Published' });
    assert.equal(opts.upsert, true);
    assert.ok(calls.invalidated.includes('products'));
    assert.ok(calls.queued.includes('/products/new-ganesh') && calls.queued.includes('/product-categories/marble-idols'));

    calls.redirect.length = 0;
    await contentEvents.handle({ type: 'blog', doc: { slug: 'b2', status: 'Draft' }, before: { slug: 'b1', status: 'Draft' } });
    assert.equal(calls.redirect.length, 0, 'draft slug changes need no redirect');
  } finally {
    restore();
  }
});

test('vendor-side slug edits on a live product are dropped; admin edits pass', async () => {
  const Product = { findById: () => query({ slug: 'kept-slug', lifecycle: 'Published', sku: 'A1' }) };
  const vendorReq = { user: { role: 'vendor' }, params: { id: 'p1' }, body: { slug: 'changed', seo: { general: { slug: 'changed' } } } };
  await lockLiveSlug(Product)(vendorReq, {}, () => {});
  assert.equal(vendorReq.body.slug, 'kept-slug');
  assert.equal(vendorReq.body.seo.general.slug, 'kept-slug');
  const adminReq = { user: { role: 'admin' }, params: { id: 'p1' }, body: { slug: 'changed' } };
  await lockLiveSlug(Product)(adminReq, {}, () => {});
  assert.equal(adminReq.body.slug, 'changed');
});

// ---- P4 blocked vendor -------------------------------------------------------------------
test('blocked vendor: products flagged and excluded by LIVE_PRODUCT', async () => {
  assert.deepEqual(LIVE_PRODUCT.vendorBlocked, { $ne: true });
  assert.equal(isLiveProduct({ lifecycle: 'Published', sku: 'X', vendorBlocked: true }), false);
  assert.equal(isLiveProduct({ lifecycle: 'Published', sku: 'X' }), true);

  const { calls, restore } = stubDeps();
  try {
    await contentEvents.handle({ type: 'vendor', doc: { _id: 'v1', isBlocked: true }, before: { _id: 'v1', isBlocked: false } });
    assert.deepEqual(calls.product[0], [{ vendor: 'v1' }, { $set: { vendorBlocked: true } }]);
    await contentEvents.handle({ type: 'vendor', doc: { _id: 'v1', isBlocked: false }, before: { _id: 'v1', isBlocked: true } });
    assert.deepEqual(calls.product[1], [{ vendor: 'v1' }, { $set: { vendorBlocked: false } }]);
    await contentEvents.handle({ type: 'vendor', doc: { _id: 'v1', isBlocked: false }, before: { _id: 'v1', isBlocked: false } });
    assert.equal(calls.product.length, 2, 'no change, no write');
  } finally {
    restore();
  }
});

// ---- P9 IndexNow ---------------------------------------------------------------------------
test('IndexNow: queued and sent only on production for the production host', async () => {
  const { isIndexableRequest } = require('../utils/siteHost');
  const env = process.env.NODE_ENV;
  try {
    indexNow._reset();
    process.env.NODE_ENV = 'production';
    // Staging: requests for jaipurio.sakha.cloud never switch it on.
    indexNow.noteRequest({ headers: { host: 'jaipurio.sakha.cloud' } }, isIndexableRequest);
    assert.equal(indexNow.queue(['/blog/a']), false);
    assert.deepEqual(indexNow._pending(), []);

    // Not production NODE_ENV: off even for the real host.
    process.env.NODE_ENV = 'development';
    indexNow.noteRequest({ headers: { host: 'jaipurio.in' } }, isIndexableRequest);
    assert.equal(indexNow.queue(['/blog/a']), false);

    process.env.NODE_ENV = 'production';
    assert.equal(indexNow.queue(['/blog/a', '/', '/blog/a']), true);
    const sent = [];
    const fetchImpl = async (url, init) => {
      sent.push({ url, body: JSON.parse(init.body) });
      return { status: 202 };
    };
    const r = await indexNow.flush({ key: 'k123', fetchImpl });
    assert.equal(r.accepted, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, 'https://api.indexnow.org/indexnow');
    assert.equal(sent[0].body.host, 'jaipurio.in');
    assert.deepEqual(sent[0].body.urlList, ['https://jaipurio.in/blog/a', 'https://jaipurio.in/']);
  } finally {
    process.env.NODE_ENV = env;
    indexNow._reset();
  }
});

test('IndexNow submit drops URLs of other hosts', async () => {
  const sent = [];
  await indexNow.submit(['/a', 'https://jaipurio.sakha.cloud/b'], { key: 'k', fetchImpl: async (u, i) => (sent.push(JSON.parse(i.body)), { status: 200 }) });
  assert.deepEqual(sent[0].urlList, ['https://jaipurio.in/a']);
});

// ---- P2 redirect lookup and the shell answer ---------------------------------------------
const FakeRedirect = (rows) => ({ find: () => query(rows) });

test('redirect lookup: 301 / 302, chains and loops', async () => {
  redirects.reset();
  const R = FakeRedirect([
    { from: '/products/old', to: '/products/new', type: '301' },
    { from: '/sale', to: '/shop?offers=1', type: '302' },
    { from: '/a', to: '/b', type: '301' },
    { from: '/b', to: '/c', type: '301' },
    { from: '/loop1', to: '/loop2', type: '301' },
    { from: '/loop2', to: '/loop1', type: '301' },
  ]);
  assert.deepEqual(await redirects.lookup('/products/old/', R), { to: '/products/new', status: 301 });
  redirects.reset();
  assert.deepEqual(await redirects.lookup('/sale', R), { to: '/shop?offers=1', status: 302 });
  assert.deepEqual(await redirects.lookup('/a', R), { to: '/c', status: 301 });
  assert.equal(await redirects.lookup('/loop1', R), null);
  assert.equal(await redirects.lookup('/products/live', R), null);
  redirects.reset();
});

test('seo-shell answers a saved redirect with 301 before drawing the page', async () => {
  redirects.reset();
  await redirects.lookup('/', FakeRedirect([{ from: '/products/old', to: '/products/new', type: '301' }])); // primes the map
  await shellRoutes.getShell(async () => ({ ok: true, text: async () => SHELL }));
  const app = express();
  app.use('/', shellRoutes);
  const server = http.createServer(app).listen(0);
  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/api/seo-shell`, { headers: { 'x-shell-path': '/products/old' }, redirect: 'manual' });
    assert.equal(res.status, 301);
    assert.equal(res.headers.get('location'), '/products/new');
  } finally {
    server.close();
    redirects.reset();
  }
});

// ---- P7 / P8 / noindex -------------------------------------------------------------------
const models = ({ product = null, blog = null, page = null, reviews = [] } = {}) => ({
  Product: { findOne: () => query(product), find: () => query([]), distinct: async () => [] },
  Category: { findOne: () => query(null), find: () => query([]) },
  Blog: { findOne: () => query(blog), find: () => query([]) },
  Page: { findOne: () => query(page) },
  Review: { aggregate: async () => reviews },
});

test('product schema rating comes from approved reviews, not the stored fields; none -> no aggregateRating', async () => {
  const id = new mongoose.Types.ObjectId();
  const product = { _id: id, name: 'Ganesh', slug: 'ganesh', price: 500, rating: 5, reviews: 99, description: 'x', seo: {} };
  const withReviews = await pageFor('/products/ganesh', models({ product, reviews: [{ _id: id, sum: 9, count: 2 }] }));
  assert.deepEqual(withReviews.jsonLd[0].aggregateRating, { '@type': 'AggregateRating', ratingValue: '4.5', reviewCount: '2' });
  const none = await pageFor('/products/ganesh', models({ product, reviews: [] }));
  assert.equal(none.jsonLd[0].aggregateRating, undefined, 'stored rating 5 / 99 reviews must not be used');
});

test('blog / page with seo noindex get the robots meta; draft blog URLs are record paths (404)', async () => {
  const blog = { title: 'IPO allotment status guide', slug: 'ipo-allotment-status-guide', content: '<p>x</p>', seo: { advanced: { noIndex: true }, general: { robots: 'noindex,follow' } } };
  const page = await pageFor('/blog/ipo-allotment-status-guide', models({ blog }));
  assert.equal(page.noindex, true);
  assert.match(renderShell(SHELL, page, 'https://jaipurio.in'), /<meta name="robots" content="noindex, follow" \/>/);
  const robotsOnly = await pageFor('/blog/b', models({ blog: { ...blog, slug: 'b', seo: { general: { robots: 'noindex,follow' } } } }));
  assert.equal(robotsOnly.noindex, true);
  const cms = await pageFor('/some-page', models({ page: { name: 'P', slug: 'some-page', content: 'c', seo: { advanced: { noIndex: true } } } }));
  assert.equal(cms.noindex, true);
  const normal = await pageFor('/blog/c', models({ blog: { ...blog, slug: 'c', seo: {} } }));
  assert.equal(normal.noindex, false);
  assert.equal(shellRoutes.isRecordPath('/blog/draft-post'), true);
  assert.equal(await shellRoutes.cityNoindex('/shop/london', { CityPage: { findOne: () => query({ status: 'Published', indexable: false }) } }), true);
  assert.equal(await shellRoutes.cityNoindex('/shop/london', { CityPage: { findOne: () => query({ status: 'Published', indexable: true }) } }), false);
});

// ---- network links (owner, 5 Dec 2026) ---------------------------------------------------
const NETWORK_P =
  '<p style="margin-top:1em">For authentic Indian sweets and namkeen in Jaipur, visit <a href="https://govindam.co.in/">[Govindam Sweets]</a>. Planning a trip around Rajasthan? <a href="https://traveltaxi.in/">[Travel Taxi]</a> provides reliable transportation across the state.</p>';

test('network links: whole <p>/<li> with a link to the owner\'s other sites is removed, the rest is byte-identical', () => {
  const keep = '<h2>Care tips</h2>\n<p>Wipe marble with a <a href="/blog/marble-care">soft cloth</a>.</p>\n';
  assert.equal(stripNetworkLinks(keep + NETWORK_P), keep);
  assert.equal(stripNetworkLinks(keep), keep, 'no network link: unchanged');
  assert.equal(stripNetworkLinks('<p>a</p><p>See <a href="https://www.govindam.co.in/shop">shop</a></p>'), '<p>a</p>');
  assert.equal(stripNetworkLinks('<ul><li>x</li><li><a href="//vrajera.com">v</a></li></ul>'), '<ul><li>x</li></ul>');
  assert.equal(stripNetworkLinks('<p><a href="https://notgovindam.co.in.example.com/">x</a></p>'), '<p><a href="https://notgovindam.co.in.example.com/">x</a></p>');
  assert.deepEqual(cleanBlog({ content: keep + NETWORK_P, description: 'd' }), { content: keep, description: 'd' });
});

test('network links never reach the blog page HTML', async () => {
  const blog = { title: 'T', slug: 't', content: `<p>Real text.</p>${NETWORK_P}`, seo: {} };
  const page = await pageFor('/blog/t', models({ blog }));
  const html = renderShell(SHELL, page, 'https://jaipurio.in');
  assert.doesNotMatch(html, /govindam\.co\.in|traveltaxi\.in/);
  assert.match(html, /Real text\./);
});

test('content events never throw, even when every dependency fails', async () => {
  const saved = { ...contentEvents.deps };
  const boom = () => {
    throw new Error('down');
  };
  Object.assign(contentEvents.deps, { invalidate: boom, Redirect: boom, Product: boom, Category: boom, indexNow: boom, redirects: boom });
  const warn = console.warn;
  console.warn = () => {};
  try {
    await contentEvents.handle({ type: 'product', doc: { slug: 'b', lifecycle: 'Published' }, before: { slug: 'a', lifecycle: 'Published' } });
    await contentEvents.handle({ type: 'vendor', doc: { _id: 'v', isBlocked: true }, before: { isBlocked: false } });
    contentEvents.emitChange({ type: 'blog', doc: null });
    await tick();
  } finally {
    console.warn = warn;
    Object.assign(contentEvents.deps, saved);
  }
});

test('blog save cleans network links from edited text only', async () => {
  const Blog = require('../models/blogModel');
  const b = new Blog({ name: 'x', content: `<p>Real.</p>${NETWORK_P}`, description: 'plain' });
  await Blog.schema.s.hooks.execPre('save', b, []);
  assert.equal(b.content, '<p>Real.</p>');
  assert.equal(b.description, 'plain');
});
