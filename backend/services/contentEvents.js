// One write, live everywhere. Every content model calls watch(schema, type); after any
// save / update / delete (admin, vendor web, vendor app, MCP connector, scripts) the change
// is handled once, after the response (setImmediate), and never throws:
//   - public API caches of that type and its dependents are cleared (utils/cache.js)
//   - in-process caches (shell categories, llms.txt, redirect map) are reset via onChange()
//   - a live record whose slug changed gets a 301 Redirect old -> new path
//   - a vendor block/unblock is copied to that vendor's products (Product.vendorBlocked)
//   - changed live URLs are queued for IndexNow (production only, services/indexNow.js)
//   - optional: a newly published product/blog/offer is announced on FCM topic
//     "catalog-updates" (only with CATALOG_PUSH=true)

const SNAPSHOT = 'slug status lifecycle published isActive isBlocked indexable categoryRef vendor';

const TYPES = {
  product: {
    cache: ['products'],
    path: (d) => `/products/${d.slug}`,
    live: (d) => d.lifecycle === 'Published' || d.published === true || (!d.lifecycle && d.status === 'approved'),
    list: '/shop',
    push: (d) => ({ title: 'New on Jaipurio', body: d.name || d.title, link: `/products/${d.slug}`, image: d.image }),
  },
  category: { cache: ['categories'], path: (d) => `/product-categories/${d.slug}`, live: (d) => d.isActive !== false, list: '/shop' },
  blog: {
    cache: ['blogs'],
    path: (d) => `/blog/${d.slug}`,
    live: (d) => d.status === 'Published',
    list: '/blog',
    push: (d) => ({ title: 'New on the Jaipurio blog', body: d.title || d.name, link: `/blog/${d.slug}`, image: d.image }),
  },
  blogCategory: { cache: ['blogs'] },
  page: { cache: ['policies'], path: (d) => `/${d.slug}`, live: (d) => d.status === 'Published' },
  cityPage: { path: (d) => `/shop/${d.slug}`, live: (d) => d.status === 'Published' && d.indexable !== false, list: '/shop' },
  banner: { cache: ['banners'] },
  offer: {
    cache: ['offers'],
    live: (d) => d.isActive !== false,
    push: (d) => ({ title: d.badge || 'New offer', body: d.title, link: '/shop?offers=1', image: d.image }),
  },
  coupon: { cache: ['coupons'] },
  settings: { cache: ['settings'] },
  policy: { cache: ['policies'] },
  testimonial: { cache: ['testimonials'] },
  menu: {},
  widget: {},
  slider: {},
  redirect: {},
  vendor: { cache: ['products'] },
  review: { cache: ['products'] }, // ratings shown on product lists
};

const listeners = new Set();
/** fn({type, doc, before, action}) for in-process caches; errors are ignored. */
const onChange = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

// Swappable in tests.
const deps = {
  invalidate: (...names) => require('../utils/cache').invalidateCatalog(...names),
  Redirect: () => require('../models/redirectModel'),
  Product: () => require('../models/productModel'),
  Category: () => require('../models/categoryModel'),
  indexNow: () => require('./indexNow'),
  redirects: () => require('./redirects'),
  sendToTopic: (...a) => require('./firebaseAdmin').sendToTopic(...a),
};

const plain = (d) => (d && typeof d.toObject === 'function' ? d.toObject() : d) || null;
const usableSlug = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(s);

/** Handles one change. Returns what it did (for tests); never throws. */
async function handle({ type, doc, before, action = 'update' }) {
  const done = { type, action, cache: [], redirect: null, vendorProducts: null, indexNow: [], push: null };
  const t = TYPES[type];
  if (!t) return done;
  doc = plain(doc);
  before = plain(before);

  const step = async (fn) => {
    try {
      await fn();
    } catch (err) {
      console.warn(`contentEvents ${type}/${action}:`, err.message);
    }
  };

  // 1. API caches
  if (t.cache) await step(async () => {
    await deps.invalidate(...t.cache);
    done.cache = t.cache;
  });

  // 2. In-process caches
  if (type === 'redirect') await step(() => deps.redirects().reset());
  for (const fn of listeners) await step(() => fn({ type, doc, before, action }));

  const wasLive = Boolean(before && t.live && t.live(before));
  const isLive = Boolean(doc && action !== 'delete' && t.live && t.live(doc));

  // 3. Live slug changed: 301 old -> new (and old chains now point at the new path).
  if (t.path && wasLive && isLive && before.slug && doc.slug && before.slug !== doc.slug) {
    await step(async () => {
      const from = t.path(before);
      const to = t.path(doc);
      const R = deps.Redirect();
      await R.updateOne({ from }, { $set: { to, type: '301', status: 'Published' } }, { upsert: true });
      await R.updateMany({ to: from }, { $set: { to } });
      await R.deleteOne({ from: to }); // the new path is a live page now
      deps.redirects().reset();
      done.redirect = { from, to };
    });
  }

  // 4. Vendor blocked / unblocked: their products leave / return to the shop.
  if (type === 'vendor' && doc && doc._id && Boolean(before?.isBlocked) !== Boolean(doc.isBlocked)) {
    await step(async () => {
      const blocked = Boolean(doc.isBlocked);
      await deps.Product().updateMany({ vendor: doc._id }, { $set: { vendorBlocked: blocked } });
      done.vendorProducts = blocked;
    });
  }

  // 5. IndexNow for live URLs that appeared, changed or went away.
  if (t.path && (wasLive || isLive)) {
    await step(async () => {
      const paths = new Set(['/']);
      if (t.list) paths.add(t.list);
      if (isLive && usableSlug(doc.slug)) paths.add(t.path(doc));
      if (wasLive && usableSlug(before.slug)) paths.add(t.path(before));
      const catId = (doc && doc.categoryRef) || (before && before.categoryRef);
      if (type === 'product' && catId) {
        const c = await deps.Category().findById(catId).select('slug').lean();
        if (c && usableSlug(c.slug)) paths.add(`/product-categories/${c.slug}`);
      }
      if (deps.indexNow().queue([...paths])) done.indexNow = [...paths];
    });
  }

  // 6. Optional push to apps that listen for catalogue changes.
  if (t.push && isLive && !wasLive && process.env.CATALOG_PUSH === 'true' && (action === 'create' || before)) {
    await step(async () => {
      done.push = await deps.sendToTopic('catalog-updates', { ...t.push(doc), category: 'promotion', data: { type } });
    });
  }
  return done;
}

/** Fire-and-forget, after the current response. */
function emitChange(evt) {
  setImmediate(() => {
    handle(evt).catch(() => {});
  });
}

/** Registers save / update / delete hooks on a schema. Call before mongoose.model(). */
function watch(schema, type) {
  const needBefore = Boolean(TYPES[type] && (TYPES[type].path || type === 'vendor'));

  schema.pre('save', async function ceBeforeSave() {
    this.$locals.ceAction = this.isNew ? 'create' : 'update';
    if (this.isNew || !needBefore) return;
    if (!['slug', 'status', 'lifecycle', 'published', 'isActive', 'isBlocked', 'indexable', 'categoryRef'].some((f) => this.isModified(f))) {
      this.$locals.ceBefore = this.toObject(); // nothing that matters changed: before = now
      return;
    }
    try {
      this.$locals.ceBefore = await this.constructor.findById(this._id).select(SNAPSHOT).lean();
    } catch {
      /* best effort */
    }
  });
  schema.post('save', function ceAfterSave(doc) {
    emitChange({ type, doc, before: doc.$locals.ceBefore, action: doc.$locals.ceAction || 'update' });
  });

  async function snapshotOne() {
    if (!needBefore) return;
    try {
      this._ceBefore = await this.model.findOne(this.getFilter()).select(`${SNAPSHOT} _id`).lean();
    } catch {
      /* best effort */
    }
  }
  schema.pre(['findOneAndUpdate', 'updateOne', 'findOneAndDelete', 'deleteOne'], { document: false, query: true }, snapshotOne);
  schema.pre('updateMany', { document: false, query: true }, async function snapshotMany() {
    if (type !== 'vendor') return;
    try {
      this._ceBeforeMany = await this.model.find(this.getFilter()).select('_id isBlocked').lean();
    } catch {
      /* best effort */
    }
  });

  schema.post(['findOneAndUpdate', 'updateOne'], { document: false, query: true }, function ceAfterUpdate() {
    const before = this._ceBefore;
    const model = this.model;
    if (!before || !before._id) return emitChange({ type, doc: null, before: null, action: 'update' });
    setImmediate(async () => {
      try {
        const doc = await model.findById(before._id).lean();
        await handle({ type, doc, before, action: 'update' });
      } catch {
        /* never throws */
      }
    });
  });
  schema.post('updateMany', { document: false, query: true }, function ceAfterMany() {
    const many = this._ceBeforeMany;
    const model = this.model;
    if (!many || !many.length) return emitChange({ type, doc: null, before: null, action: 'update' });
    setImmediate(async () => {
      try {
        const now = await model.find({ _id: { $in: many.map((d) => d._id) } }).lean();
        const byId = new Map(many.map((d) => [String(d._id), d]));
        for (const doc of now) await handle({ type, doc, before: byId.get(String(doc._id)), action: 'update' });
      } catch {
        /* never throws */
      }
    });
  });
  schema.post(['findOneAndDelete', 'deleteOne'], { document: false, query: true }, function ceAfterDelete(res) {
    const before = this._ceBefore || (res && res._id ? res : null);
    emitChange({ type, doc: null, before, action: 'delete' });
  });
  schema.post('deleteOne', { document: true, query: false }, function ceAfterDocDelete(doc) {
    emitChange({ type, doc: null, before: doc, action: 'delete' });
  });
  schema.post('deleteMany', { document: false, query: true }, function ceAfterDeleteMany() {
    emitChange({ type, doc: null, before: null, action: 'delete' });
  });
}

module.exports = { watch, emitChange, handle, onChange, TYPES, deps };
