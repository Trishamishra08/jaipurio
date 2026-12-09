const Product = require('../models/productModel');
const { notify } = require('../services/notify');
const Inventory = require('../models/inventoryModel');
const Category = require('../models/categoryModel');
const Review = require('../models/reviewModel');
const mongoose = require('mongoose');
const { invalidateCatalog } = require('../utils/cache');
const { optimizeMediaUrls } = require('../utils/imageOptimize');
const { lifecycleToLegacyStatus, stockStatusFromQty } = require('../constants/flow');
const { LIVE_PRODUCT, isTestProduct } = require('../utils/liveProduct');
const { serializeProduct } = require('../utils/marketplace');
const { normalizeSeo, slugify } = require('../utils/seoFields');
const { ensureRichCopy } = require('../utils/productCopy');
const { resolveProductImages, resolveImageUrl } = require('../utils/minioStorage');

// Who may change a product: an admin, or the vendor who owns it. Customers never.
const isOwnerVendor = (user, product) =>
  user?.role === 'vendor' && product?.vendor != null && String(product.vendor._id || product.vendor) === String(user._id);
const canManageProduct = (user, product) => user?.role === 'admin' || isOwnerVendor(user, product);
const canCreateProduct = (user) => user?.role === 'admin' || user?.role === 'vendor';

const isUsableImageUrl = (url) =>
  typeof url === 'string' && url.trim() !== '' && !url.startsWith('blob:');

const normalizeProductMedia = (body = {}) => {
  const images = [...new Set([
    ...(Array.isArray(body.images) ? body.images : []),
    body.image,
    body.featuredImage,
  ].filter(isUsableImageUrl))];
  return {
    images,
    image: images[0] || body.image || ''
  };
};

/** Product video link: https only (an uploaded file or YouTube); anything else is dropped. */
const cleanVideoUrl = (v) => {
  const s = String(v || '').trim();
  return /^https:\/\/[^\s"'<>]+$/i.test(s) ? s.slice(0, 1000) : '';
};

const applyFlowFields = (body = {}, role) => {
  const title = body.title || body.name;
  let lifecycle = body.lifecycle;
  if (!lifecycle) {
    lifecycle = role === 'admin' ? 'Published' : 'Draft';
  }
  const stock = Number(body.stock ?? 0);
  const trackQuantity = body.trackQuantity !== false;
  const seo = normalizeSeo(body, title, body.description || body.content || '');
  const slug = body.slug || seo.general.slug || slugify(title || '');
  if (seo.general && !seo.general.slug) seo.general.slug = slug;
  const specificationTable =
    body.specificationTable === '' || body.specificationTable === 'None'
      ? null
      : body.specificationTable;
  return {
    ...body,
    ...normalizeProductMedia(body),
    name: title,
    title,
    slug,
    storeName: body.store || body.storeName,
    salePrice: body.salePrice || body.oldPrice,
    oldPrice: body.oldPrice || body.salePrice,
    isFeatured: Boolean(body.isFeatured || body.bestseller),
    lifecycle,
    status: lifecycleToLegacyStatus(lifecycle),
    published: lifecycle === 'Published',
    stockStatus: body.stockStatus || stockStatusFromQty(stock, trackQuantity),
    trackQuantity,
    specificationTable,
    ...(body.video !== undefined ? { video: cleanVideoUrl(body.video) } : {}),
    seo,
    seoTitle: seo.general.metaTitle || body.seoTitle || '',
    seoDescription: seo.general.metaDescription || body.seoDescription || '',
  };
};

// list: true is for admin lists, which load without `content`. They skip the
// placeholder-copy generation (it would rebuild ~1.9 MB of HTML for 1,500+
// products that the list never shows) and do not return `content` at all.
// rawCopy: return description/content exactly as saved (editor screens). Without it, short
// copy is filled out by ensureRichCopy for the storefront.
const injectStock = async (products, { list = false, rawCopy = false } = {}) => {
  const isArray = Array.isArray(products);
  const prodArray = isArray ? products : [products];
  if (prodArray.length === 0) return isArray ? [] : null;

  const productIds = prodArray.map(p => p._id);
  const inventories = await Inventory.find({ product: { $in: productIds } }).lean();
  // One lookup per product instead of scanning every inventory row each time.
  const invByProduct = new Map();
  for (const i of inventories) {
    const key = i.product ? i.product.toString() : '';
    if (key && !invByProduct.has(key)) invByProduct.set(key, i);
  }

  const mapped = prodArray.map(p => {
    const inv = invByProduct.get(p._id.toString());
    const serialized = serializeProduct(p, inv);
    if (list) {
      delete serialized.content;
    } else if (!rawCopy) {
      const copy = ensureRichCopy(
        serialized.title || serialized.name,
        serialized.description,
        serialized.content
      );
      serialized.description = copy.description;
      serialized.content = copy.content;
    }
    if (serialized.vendor && typeof serialized.vendor === 'object') {
      serialized.vendor = {
        ...serialized.vendor,
        _id: serialized.vendor._id ? serialized.vendor._id.toString() : serialized.vendor._id
      };
    }
    return optimizeMediaUrls(serialized);
  });
  return isArray ? mapped : mapped[0];
};

const syncInventory = async (product, stock, extra = {}) => {
  const qty = Number(stock ?? 0);
  const trackQuantity = typeof extra.trackQuantity === 'boolean' ? extra.trackQuantity : product.trackQuantity !== false;
  const payload = {
    product: product._id,
    vendor: product.vendor,
    admin: product.admin,
    stock: qty,
    warehouse: extra.warehouse || product.warehouse,
    trackQuantity,
    stockStatus: stockStatusFromQty(qty, trackQuantity),
  };
  const inventory = await Inventory.findOneAndUpdate(
    { product: product._id },
    payload,
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  product.stockStatus = payload.stockStatus;
  await product.save();
  return inventory;
};

// ── Public product output (storefront + apps) ────────────────────────────────
// Internal fields never go to a shopper: cost price, rejection notes, warehouse,
// the admin who listed it and the low-stock flag. Admins and the owning vendor
// still get the full record from GET /api/products/:id.
const PUBLIC_HIDDEN = ['costPerItem', 'rejectReason', 'warehouse', 'admin', 'lowStock'];
// `view=card` (shop grid): only what a product card shows.
const CARD_FIELDS = [
  '_id', 'id', 'name', 'title', 'slug', 'image', 'iconImage', 'price', 'salePrice', 'oldPrice',
  'rating', 'reviews', 'category', 'stockStatus', 'available', 'vendor', 'store', 'storeName',
  'labels', 'hasVariants', 'isFeatured', 'bestseller', 'legacyBrand', 'minQty', 'maxQty',
];
const CARD_SELECT = 'name title slug image images iconImage price salePrice oldPrice category vendor storeName stockStatus trackQuantity stock hasVariants variants.stock variants.status labels isFeatured bestseller legacyBrand minQty maxQty lifecycle status published';

/** Out of stock when marked so, or when stock is tracked, the count is 0 and no variant has stock. */
const isProductAvailable = (p) => {
  if (String(p.stockStatus || '').toLowerCase().includes('out')) return false;
  // Not tracked, or tracked but the count was never entered: follow stockStatus (checked above).
  if (p.trackQuantity === false || p.stockCounted === false) return true;
  if (Number(p.stock) > 0) return true;
  return (p.variants || []).some((v) => v && v.status !== 'Draft' && Number(v.stock) > 0);
};

const toPublicProduct = (p, { card = false } = {}) => {
  if (!p) return p;
  const available = isProductAvailable(p);
  const out = { ...p, available, stockStatus: available ? 'In Stock' : 'Out of Stock' };
  PUBLIC_HIDDEN.forEach((k) => delete out[k]);
  if (out.vendor && typeof out.vendor === 'object') {
    out.vendor = { _id: out.vendor._id, storeName: out.vendor.storeName || '' };
  }
  if (!card) return out;
  const slim = {};
  CARD_FIELDS.forEach((k) => {
    if (out[k] !== undefined) slim[k] = out[k];
  });
  slim.images = Array.isArray(out.images) && out.images.length ? [out.images[0]] : [];
  return slim;
};

// Every sort ends with `_id` as a tiebreaker — `reviews`/`rating`/`price` are
// frequently equal across many products (e.g. the same default rating), and
// without a unique tiebreaker Mongo's tie order isn't guaranteed stable
// between separate skip/limit calls, which silently duplicates or skips rows
// across pages.
// Discount as a fraction (0.4 = 40% off), worked out the same way the storefront
// shows it: selling price = sale price when it is below the list price; compared
// against the marked old price, else the list price.
const DISCOUNT_EXPR = {
  $let: {
    vars: { list: { $ifNull: ['$price', 0] }, sale: { $ifNull: ['$salePrice', 0] }, old: { $ifNull: ['$oldPrice', 0] } },
    in: {
      $let: {
        vars: { sell: { $cond: [{ $and: [{ $gt: ['$$sale', 0] }, { $lt: ['$$sale', '$$list'] }] }, '$$sale', '$$list'] } },
        in: {
          $let: {
            vars: { cmp: { $cond: [{ $gt: ['$$old', '$$sell'] }, '$$old', '$$list'] } },
            in: { $cond: [{ $and: [{ $gt: ['$$cmp', '$$sell'] }, { $gt: ['$$cmp', 0] }] }, { $divide: [{ $subtract: ['$$cmp', '$$sell'] }, '$$cmp'] }, 0] },
          },
        },
      },
    },
  },
};

// The price the customer pays (sale price when below the list price).
const SELLING_PRICE_EXPR = {
  $cond: [
    { $and: [{ $gt: [{ $ifNull: ['$salePrice', 0] }, 0] }, { $lt: ['$salePrice', { $ifNull: ['$price', 0] }] }] },
    '$salePrice',
    { $ifNull: ['$price', 0] },
  ],
};

const PRODUCT_SORTS = {
  popular: { reviews: -1, rating: -1, _id: 1 },
  new: { createdAt: -1, _id: 1 },
  'price-low': { price: 1, _id: 1 },
  'price-high': { price: -1, _id: 1 },
  rating: { rating: -1, reviews: -1, _id: 1 },
};

// ── Ratings (computed from approved customer reviews — never a placeholder) ──────────
const RATING_PRIOR = 3; // a product / seller starts with this many "average" reviews, so one lucky 5★ cannot outrank 50 genuine 4.8★

const roundRating = (sum, count) => (count ? Math.round((sum / count) * 10) / 10 : 0);

/** Sets the real `rating` (average) and `reviews` (count) on serialized products; 0 / 0 when nobody has reviewed yet. */
const attachRatings = async (products) => {
  const list = (Array.isArray(products) ? products : [products]).filter(Boolean);
  const ids = list.map((p) => p._id).filter(Boolean).map((id) => new mongoose.Types.ObjectId(String(id)));
  if (!ids.length) return products;
  const rows = await Review.aggregate([
    { $match: { isApproved: true, product: { $in: ids } } },
    { $group: { _id: '$product', sum: { $sum: '$rating' }, count: { $sum: 1 } } },
  ]);
  const byId = new Map(rows.map((r) => [String(r._id), r]));
  list.forEach((p) => {
    const r = byId.get(String(p._id));
    p.rating = r ? roundRating(r.sum, r.count) : 0;
    p.reviews = r ? r.count : 0;
  });
  return products;
};

// @desc    Top-rated products, ranked from real customer reviews
// @route   GET /api/products/top-rated?limit=8&minReviews=1&rankBy=seller|product
//   rankBy=seller  → products of the best-rated SELLERS first (a seller's rating = all reviews on their products),
//                    then the product's own rating
//   rankBy=product → purely each product's own rating
// Ratings are smoothed (see RATING_PRIOR) so a single review cannot dominate. Only products with at least
// `minReviews` approved reviews are returned; products without reviews are never ranked.
const getTopRatedProducts = async (req, res) => {
  try {
    const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
    const limit = clamp(parseInt(req.query.limit, 10) || 8, 1, 40);
    const minReviews = clamp(parseInt(req.query.minReviews, 10) || 1, 1, 50);
    const rankBy = req.query.rankBy === 'product' ? 'product' : 'seller';

    const rows = await Review.aggregate([
      { $match: { isApproved: true } },
      { $group: { _id: '$product', sum: { $sum: '$rating' }, count: { $sum: 1 } } },
    ]);
    if (!rows.length) return res.status(200).json({ success: true, data: { products: [], ratedCount: 0 } });

    const live = LIVE_PRODUCT;
    const filter = { _id: { $in: rows.map((r) => r._id) }, $and: [live] };
    if (req.query.category) filter.$and.push(await buildCategoryClause(req.query.category));
    const products = await Product.find(filter)
      .populate('vendor', 'storeName fullName')
      .populate('admin', 'name')
      .lean();

    const stat = new Map(rows.map((r) => [String(r._id), r]));
    const sellerKey = (p) => (p.vendor ? String(p.vendor._id || p.vendor) : 'platform');

    // average over every review of the live products, and per seller
    let allSum = 0;
    let allCount = 0;
    const sellers = new Map();
    products.forEach((p) => {
      const s = stat.get(String(p._id));
      allSum += s.sum;
      allCount += s.count;
      const k = sellerKey(p);
      const cur = sellers.get(k) || { sum: 0, count: 0 };
      sellers.set(k, { sum: cur.sum + s.sum, count: cur.count + s.count });
    });
    const globalAvg = allCount ? allSum / allCount : 4;
    const smooth = (sum, count) => (sum + RATING_PRIOR * globalAvg) / (count + RATING_PRIOR);

    const ranked = products
      .filter((p) => stat.get(String(p._id)).count >= minReviews)
      .map((p) => {
        const s = stat.get(String(p._id));
        const sel = sellers.get(sellerKey(p));
        return { p, s, sel, productScore: smooth(s.sum, s.count), sellerScore: smooth(sel.sum, sel.count) };
      })
      .sort((a, b) =>
        rankBy === 'seller'
          ? b.sellerScore - a.sellerScore || b.productScore - a.productScore || b.s.count - a.s.count
          : b.productScore - a.productScore || b.s.count - a.s.count
      )
      .slice(0, limit);

    const out = await resolveProductImages(await injectStock(ranked.map((r) => r.p)));
    out.forEach((item, i) => {
      const { s, sel, p } = ranked[i];
      item.rating = roundRating(s.sum, s.count);
      item.reviews = s.count;
      item.sellerName = (p.vendor && (p.vendor.storeName || p.vendor.fullName)) || 'Jaipurio';
      item.sellerRating = roundRating(sel.sum, sel.count);
      item.sellerReviews = sel.count;
    });

    res.set('Cache-Control', 'public, max-age=60');
    res.status(200).json({ success: true, data: { products: out.map((p) => toPublicProduct(p)), ratedCount: ranked.length } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// `?category=` accepts a category title or slug. Products carry every category
// they belong to plus its ancestors in `categoryIds`, so picking a parent
// ("Brass Idols") also lists everything filed under its children ("Ganesha").
// The plain `category` string is kept as a fallback for products that predate
// the taxonomy import or sit in a category with no Category document.
const buildCategoryClause = async (value) => {
  const raw = String(value).trim();
  const cat = await Category.findOne({
    isActive: { $ne: false },
    $or: [{ slug: raw }, { title: new RegExp(`^${escapeRegex(raw)}$`, 'i') }],
  })
    .sort({ legacyId: -1 }) // imported taxonomy wins over same-named topic categories
    .select('_id title')
    .lean();
  // Old links (banners, bookmarks) may use a retired name like "Idols" — fall
  // back to the broadest live category containing it, e.g. "Religious Statuary Idols".
  const fuzzy = cat
    ? null
    : await Category.findOne({ isActive: { $ne: false }, title: new RegExp(escapeRegex(raw), 'i') })
        .sort({ level: 1, sortOrder: 1 })
        .select('_id title')
        .lean();
  if (fuzzy) return { $or: [{ categoryIds: fuzzy._id }, { category: fuzzy.title }] };
  if (!cat) return { category: raw };
  return { $or: [{ categoryIds: cat._id }, { category: cat.title }] };
};

// Breadcrumb for a product: root → … → its most specific category.
const buildCategoryTrail = async (product) => {
  const trail = [];
  let cursor = product.categoryRef;
  for (let hops = 0; cursor && hops < 8; hops += 1) {
    const cat = await Category.findById(cursor).select('title slug parent').lean();
    if (!cat) break;
    trail.unshift({ title: cat.title, slug: cat.slug });
    cursor = cat.parent;
  }
  if (!trail.length && product.category) trail.push({ title: product.category, slug: slugify(product.category) });
  return trail;
};

// Mongoose casts ids in find() but not in aggregate().
const castForAggregate = (filter) => {
  const out = { ...filter };
  if (typeof out.vendor === 'string' && mongoose.Types.ObjectId.isValid(out.vendor)) out.vendor = new mongoose.Types.ObjectId(out.vendor);
  return out;
};

/** A page of products matching the filter, ordered by a computed value (biggest discount first by default). */
const findByDiscount = async (filter, skip, limit, expr = DISCOUNT_EXPR, dir = -1, select = null) => {
  const rows = await Product.aggregate([
    { $match: castForAggregate(filter) },
    { $project: { _d: expr } },
    { $sort: { _d: dir, _id: 1 } },
    { $skip: skip },
    { $limit: limit },
  ]).allowDiskUse(true);
  const docs = await Product.find({ _id: { $in: rows.map((r) => r._id) } })
    .select(select || undefined)
    .populate('vendor', 'storeName fullName')
    .populate('admin', 'name')
    .lean();
  const byId = new Map(docs.map((d) => [String(d._id), d]));
  return rows.map((r) => byId.get(String(r._id))).filter(Boolean);
};

const PUBLISHED = LIVE_PRODUCT;
const ON_SALE = { $expr: { $gt: [DISCOUNT_EXPR, 0.005] } };

// @desc    "Today's Offers" cards: per category, its biggest real discount and its top discounted products
// @route   GET /api/products/offers?categories=["A","B"]&per=2&limit=12
// @access  Public
const getOfferTiles = async (req, res) => {
  try {
    const per = Math.min(Math.max(parseInt(req.query.per, 10) || 2, 1), 6);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 12, 1), 24);
    let names = [];
    try {
      names = JSON.parse(req.query.categories || '[]');
    } catch {
      names = [];
    }
    names = (Array.isArray(names) ? names : []).map((n) => String(n).trim()).filter(Boolean).slice(0, 24);

    // Which categories get a card: the admin's choice, else the ones with the deepest discounts.
    let groups;
    if (names.length) {
      groups = await Promise.all(names.map(async (name) => ({ name, clause: await buildCategoryClause(name) })));
    } else {
      const top = await Product.aggregate([
        { $match: { ...PUBLISHED, ...ON_SALE, category: { $nin: [null, ''] } } },
        { $project: { category: 1, _d: DISCOUNT_EXPR } },
        { $group: { _id: '$category', max: { $max: '$_d' }, count: { $sum: 1 } } },
        { $match: { count: { $gte: per } } },
        { $sort: { max: -1, count: -1 } },
        { $limit: limit },
      ]).allowDiskUse(true);
      groups = top.map((g) => ({ name: g._id, clause: { category: g._id } }));
    }

    const tiles = await Promise.all(
      groups.map(async ({ name, clause }) => {
        const filter = { ...PUBLISHED, $and: [clause, ON_SALE] };
        const [products, count] = await Promise.all([findByDiscount(filter, 0, per), Product.countDocuments(filter)]);
        return { category: name, count, products };
      })
    );
    const withProducts = tiles.filter((t) => t.products.length);
    const ready = await resolveProductImages(await injectStock(withProducts.flatMap((t) => t.products)));
    await attachRatings(ready);
    const byId = new Map(ready.map((p) => [String(p._id), toPublicProduct(p)]));
    res.status(200).json({
      success: true,
      data: {
        tiles: withProducts.map((t) => ({ ...t, products: t.products.map((p) => byId.get(String(p._id))).filter(Boolean) })),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getProducts = async (req, res) => {
  try {
    const filter = { ...LIVE_PRODUCT };

    const ids = String(req.query.ids || '')
      .split(',')
      .map((id) => id.trim())
      .filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (ids.length) filter._id = { $in: ids };

    const andClauses = [];
    if (req.query.category) {
      andClauses.push(await buildCategoryClause(req.query.category));
    }
    if (req.query.vendor && mongoose.Types.ObjectId.isValid(req.query.vendor)) {
      filter.vendor = req.query.vendor;
    }
    if (req.query.bestseller === 'true') {
      filter.bestseller = true;
    }
    // Old jaipurio.in brand pages (/brands/<slug>): LeatherMart, Rangtara, …
    if (req.query.brand) {
      filter['legacyBrand.slug'] = String(req.query.brand).trim().toLowerCase();
    }
    if (req.query.tags) {
      const tagList = String(req.query.tags)
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      if (tagList.length) filter.tagList = { $in: tagList };
    }
    if (req.query.search) {
      const re = new RegExp(String(req.query.search).trim(), 'i');
      andClauses.push({ $or: [{ name: re }, { title: re }, { tags: re }] });
    }
    // Offers: only discounted products, optionally at least N% off.
    const minDiscount = Math.min(95, Math.max(0, Number(req.query.minDiscount) || 0));
    if (req.query.onSale === 'true' || minDiscount > 0) {
      andClauses.push({ $expr: { $gte: [DISCOUNT_EXPR, Math.max(minDiscount / 100, 0.005)] } });
    }
    const maxPrice = Number(req.query.maxPrice) || 0;
    if (maxPrice > 0) andClauses.push({ $expr: { $lte: [SELLING_PRICE_EXPR, maxPrice] } });
    if (andClauses.length) filter.$and = andClauses;

    const sort = PRODUCT_SORTS[req.query.sort] || PRODUCT_SORTS.popular;
    // Discount and price orders are computed (price = what the customer pays, i.e. the sale price).
    const computedSort = ids.length
      ? null
      : { discount: [DISCOUNT_EXPR, -1], 'price-low': [SELLING_PRICE_EXPR, 1], 'price-high': [SELLING_PRICE_EXPR, -1] }[req.query.sort];

    // `ids` is an exact batch lookup (cart/wishlist resolution) — always return
    // every match rather than paginating, but keep a safety cap either way.
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = ids.length
      ? Math.min(ids.length, 200)
      : Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 100);
    const skip = ids.length ? 0 : (page - 1) * limit;

    // view=card: the shop grid reads only card fields (was the whole record, 1.7 MB per 100).
    const card = req.query.view === 'card';
    const select = card ? CARD_SELECT : '-costPerItem -rejectReason';
    const [products, total] = await Promise.all([
      computedSort ? findByDiscount(filter, skip, limit, ...computedSort, select) : Product.find(filter)
        .select(select)
        .populate('vendor', 'storeName fullName')
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .lean(),
      Product.countDocuments(filter),
    ]);
    const productsWithStock = await resolveProductImages(await injectStock(products));
    await attachRatings(productsWithStock);
    res.status(200).json({
      success: true,
      data: {
        products: productsWithStock.map((p) => toPublicProduct(p, { card })),
        total,
        page,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// The category tree, limited to categories that actually contain a live
// product (directly or through a descendant) so a chip never leads to an empty
// shop page. Returned depth-first (siblings by sortOrder) so parents sit right
// before their children. Each row also carries an image — the category's own
// icon, else a photo of one of its products — for the storefront tiles.
// @desc    Where an old /product-categories/<slug> link should land: that category if it
//          has live products, else its nearest parent that does (null = whole shop)
// @route   GET /api/products/categories/resolve/:slug
// @access  Public
const resolveCategorySlug = async (req, res) => {
  try {
    const slug = String(req.params.id || '').trim().toLowerCase(); // :id so the response cache keys on it
    let cat = await Category.findOne({ slug, isActive: { $ne: false } }).sort({ legacyId: -1 }).select('_id title parent').lean();
    for (let hops = 0; cat && hops < 8; hops += 1) {
      const live = await Product.exists({ categoryIds: cat._id, ...LIVE_PRODUCT });
      if (live) return res.status(200).json({ success: true, data: { name: cat.title } });
      cat = cat.parent ? await Category.findById(cat.parent).select('_id title parent').lean() : null;
    }
    res.status(200).json({ success: true, data: { name: null } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getProductCategories = async (req, res) => {
  try {
    const live = LIVE_PRODUCT;
    const [cats, byRef, byName] = await Promise.all([
      Category.find({ isActive: { $ne: false } }).lean(),
      Product.aggregate([
        { $match: { ...live, 'categoryIds.0': { $exists: true } } },
        { $project: { categoryIds: 1, category: 1, image: 1, isFeatured: 1, reviews: 1 } },
        { $sort: { isFeatured: -1, reviews: -1 } },
        { $unwind: '$categoryIds' },
        { $group: { _id: '$categoryIds', count: { $sum: 1 }, image: { $first: '$image' } } },
      ]),
      // Products with no taxonomy ids yet — counted by their plain category name.
      Product.aggregate([
        {
          $match: {
            $and: [
              live,
              { category: { $nin: ['', null] } },
              { $or: [{ categoryIds: { $exists: false } }, { categoryIds: { $size: 0 } }] },
            ],
          },
        },
        { $project: { categoryIds: 1, category: 1, image: 1, isFeatured: 1, reviews: 1 } },
        { $sort: { isFeatured: -1, reviews: -1 } },
        { $group: { _id: '$category', count: { $sum: 1 }, image: { $first: '$image' } } },
      ]),
    ]);

    const stats = new Map(byRef.map((r) => [String(r._id), { count: r.count, image: r.image }]));
    const byTitle = new Map(cats.map((c) => [c.title.toLowerCase(), c]));
    const orphans = [];
    byName.forEach((r) => {
      const doc = byTitle.get(String(r._id).toLowerCase());
      if (!doc) return orphans.push({ name: r._id, count: r.count, image: r.image });
      const cur = stats.get(String(doc._id)) || { count: 0, image: r.image };
      stats.set(String(doc._id), { count: cur.count + r.count, image: cur.image || r.image });
    });

    const children = new Map();
    cats.forEach((c) => {
      const key = c.parent ? String(c.parent) : 'root';
      if (!children.has(key)) children.set(key, []);
      children.get(key).push(c);
    });
    const rows = [];
    const walk = (parentKey, level) => {
      (children.get(parentKey) || [])
        .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || a.title.localeCompare(b.title))
        .forEach((c) => {
          const st = stats.get(String(c._id));
          if (st && st.count > 0) {
            rows.push({
              id: String(c._id),
              name: c.title,
              slug: c.slug,
              parent: c.parent ? String(c.parent) : null,
              level,
              count: st.count,
              isFeatured: !!c.isFeatured,
              image: resolveImageUrl(c.image || st.image || '') || null,
              // Category text from admin, shown under the products (same text the server HTML has).
              ...(c.description ? { description: String(c.description) } : {}),
            });
          }
          walk(String(c._id), level + 1);
        });
    };
    walk('root', 1);
    orphans.forEach((o) =>
      rows.push({ id: o.name, name: o.name, slug: slugify(o.name), parent: null, level: 1, count: o.count, isFeatured: false, image: resolveImageUrl(o.image || '') || null })
    );

    res.status(200).json({ success: true, data: rows });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getProductById = async (req, res) => {
  try {
    const key = String(req.params.id || '').trim();
    if (!key) {
      return res.status(400).json({ success: false, message: 'Product id required' });
    }

    let product = null;
    const looksLikeObjectId = /^[a-fA-F0-9]{24}$/.test(key);

    if (looksLikeObjectId) {
      try {
        product = await Product.findById(key)
          .populate('vendor', 'storeName fullName')
          .populate('admin', 'name');
      } catch {
        product = null;
      }
    }

    if (!product) {
      product = await Product.findOne({
        $or: [{ slug: key }, { 'seo.general.slug': key }],
      })
        .populate('vendor', 'storeName fullName')
        .populate('admin', 'name');
    }

    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    // Admin and the owning vendor (editor screens) get the full record, with the copy exactly
    // as saved; shoppers get the public one. (vendor is populated, so compare its _id.)
    const ownerOrAdmin = Boolean(req.user && (req.user.role === 'admin' ||
      (req.user.role === 'vendor' && String(product.vendor?._id || product.vendor) === String(req.user._id))));
    if ((isTestProduct(product) || (product.lifecycle !== 'Published' && product.status !== 'approved')) && !ownerOrAdmin) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    const full = await resolveProductImages(await injectStock(product, { rawCopy: ownerOrAdmin }));
    full.categoryTrail = await buildCategoryTrail(product);
    await attachRatings(full);
    const data = ownerOrAdmin ? full : toPublicProduct(full);
    res.status(200).json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Powers the "similar products" rail on the product detail page — same
// category first (closest substitutes/complements), ranked by shared tags
// and price proximity to the viewed product so the cheaper, closely-related
// items that nudge cart value up surface before loosely-related ones.
const getRelatedProducts = async (req, res) => {
  try {
    const key = String(req.params.id || '').trim();
    const looksLikeObjectId = /^[a-fA-F0-9]{24}$/.test(key);
    const source = looksLikeObjectId
      ? await Product.findById(key).select('category categoryRef tagList price vendor').lean()
      : await Product.findOne({ $or: [{ slug: key }, { 'seo.general.slug': key }] })
          .select('category categoryRef tagList price vendor')
          .lean();

    if (!source) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 8, 1), 20);
    const baseFilter = {
      _id: { $ne: source._id },
      ...LIVE_PRODUCT,
    };

    // Same most-specific category first; categoryIds also pulls in products
    // filed under a child of it (e.g. a "Brass Idols" page showing Ganesha).
    const sameCategory = source.categoryRef
      ? { $or: [{ category: source.category }, { categoryIds: source.categoryRef }] }
      : { category: source.category };
    let candidates = await Product.find({ ...baseFilter, $and: [sameCategory] })
      .select('name title price oldPrice salePrice image images rating reviews category tagList vendor isFeatured slug')
      .populate('vendor', 'storeName fullName')
      .limit(60)
      .lean();

    // Same category rarely runs dry, but top up with same-vendor picks when it does
    // so the section never renders empty on thin categories.
    if (candidates.length < limit && source.vendor) {
      const fill = await Product.find({ ...baseFilter, vendor: source.vendor, category: { $ne: source.category } })
        .select('name title price oldPrice salePrice image images rating reviews category tagList vendor isFeatured slug')
        .populate('vendor', 'storeName fullName')
        .limit(limit - candidates.length)
        .lean();
      candidates = candidates.concat(fill);
    }

    const sourceTags = new Set(Array.isArray(source.tagList) ? source.tagList : []);
    const sourcePrice = Number(source.price) || 0;
    const scored = candidates.map((p) => {
      const tags = Array.isArray(p.tagList) ? p.tagList : [];
      const tagOverlap = tags.reduce((n, t) => n + (sourceTags.has(t) ? 1 : 0), 0);
      const priceDelta = sourcePrice ? Math.abs((Number(p.price) || 0) - sourcePrice) / sourcePrice : 1;
      const score =
        (p.category === source.category ? 10 : 0) +
        tagOverlap * 5 +
        (p.isFeatured ? 2 : 0) -
        priceDelta;
      return { p, score };
    });
    scored.sort((a, b) => b.score - a.score);

    const products = await resolveProductImages(
      await injectStock(scored.slice(0, limit).map((s) => s.p))
    );
    await attachRatings(products);
    res.status(200).json({ success: true, data: products });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Field names as the product editor shows them, for save errors.
const FIELD_LABEL = {
  title: 'Product name', name: 'Product name', sku: 'SKU', category: 'Category', price: 'Price',
  oldPrice: 'Price', salePrice: 'Sale price', options: 'Product options', variants: 'Variants',
  specifications: 'Specifications', specificationTable: 'Specification table', categoryRef: 'Category',
  weight: 'Weight', length: 'Length', width: 'Width', height: 'Height', stock: 'Quantity',
  minQty: 'Minimum order quantity', maxQty: 'Maximum order quantity', costPerItem: 'Cost per item',
  discountProductPrice: 'Discount price', lifecycle: 'Status', stockStatus: 'Stock status',
  seo: 'Search engine optimize', images: 'Images',
};
const labelFor = (path = '') => FIELD_LABEL[String(path).split('.')[0]] || String(path).split('.')[0];

/** Required fields that are empty, by their editor names. */
const missingRequired = (d = {}) => {
  const missing = [];
  if (!d.title && !d.name) missing.push('Product name');
  if (!d.sku) missing.push('SKU');
  if (!d.category) missing.push('Category');
  if (d.price === undefined || d.price === null || d.price === '') missing.push('Price');
  return missing;
};

/** A Mongoose validation/cast error as one plain sentence naming the fields; null for other errors. */
const productSaveProblem = (error) => {
  if (error?.name === 'ValidationError') {
    const fields = [...new Set(Object.values(error.errors || {}).map((e) => labelFor(e.path)))];
    return `Please check these fields: ${fields.join(', ')}.`;
  }
  if (error?.name === 'CastError') return `Please check this field: ${labelFor(error.path)}.`;
  return null;
};

const createProduct = async (req, res) => {
  try {
    if (!canCreateProduct(req.user)) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }
    const productData = applyFlowFields(req.body, req.user.role);

    if (req.user.role === 'admin') {
      productData.admin = req.user._id;
      if (!productData.lifecycle || productData.lifecycle === 'Draft') {
        productData.lifecycle = 'Published';
        productData.status = 'approved';
        productData.published = true;
      }
    } else {
      delete productData.admin;
      productData.vendor = req.user._id;
      productData.storeName = productData.storeName || req.user.storeName;
      if (productData.lifecycle === 'Published') {
        productData.lifecycle = 'Pending Approval';
        productData.published = false;
        productData.status = 'pending';
      }
    }

    const missing = missingRequired(productData);
    if (missing.length) {
      return res.status(400).json({ success: false, message: `Please fill in: ${missing.join(', ')}.` });
    }

    const product = await Product.create(productData);
    await syncInventory(product, req.body.stock, productData);
    const productWithStock = await injectStock(product);
    invalidateCatalog('products').catch(() => {});
    res.status(201).json({ success: true, data: productWithStock });

    if (req.user.role === 'vendor' && product.lifecycle === 'Pending Approval') {
      notify({
        event: 'admin.product_pending',
        to: { admins: true },
        data: { productName: product.title || product.name, sku: product.sku, vendorName: req.user.storeName || req.user.fullName, productId: String(product._id) },
        relatedId: product._id,
        relatedModel: 'Product',
      });
    }
  } catch (error) {
    if (res.headersSent) return;
    res.status(400).json({ success: false, message: productSaveProblem(error) || error.message });
  }
};

const getVendorProducts = async (req, res) => {
  try {
    const products = await Product.find({ vendor: req.user._id })
      .select('-content')
      .sort({ createdAt: -1 })
      .lean();
    // List view: no template copy needed (the cards show no description).
    const productsWithStock = await resolveProductImages(await injectStock(products, { list: true }));
    res.status(200).json({ success: true, data: productsWithStock });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getAdminProducts = async (req, res) => {
  try {
    const products = await Product.find({})
      .select('-content')
      .populate('vendor', 'storeName fullName')
      .populate('admin', 'name')
      .sort({ createdAt: -1 })
      .lean();
    const productsWithStock = await resolveProductImages(await injectStock(products, { list: true }));
    const LOW_STOCK_ALERT = 8;
    const summary = productsWithStock.reduce((acc, product) => {
      const stock = Number(product.stock) || 0;
      const price = Number(product.price) || 0;
      acc.totalValuation += price * stock;
      if (product.stockStatus === 'Out of Stock' || stock === 0) acc.outOfStockCount += 1;
      else if (stock < LOW_STOCK_ALERT) acc.lowStockCount += 1;
      else acc.healthyStockCount += 1;
      return acc;
    }, { totalValuation: 0, outOfStockCount: 0, lowStockCount: 0, healthyStockCount: 0 });
    summary.totalValuation = Math.round(summary.totalValuation * 100) / 100;
    summary.valuationLabel = `₹${(summary.totalValuation / 100000).toFixed(2)}L`;
    res.status(200).json({ success: true, data: productsWithStock, summary });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const updateProductStatus = async (req, res) => {
  try {
    const requested = req.body.lifecycle || req.body.status;
    const map = {
      approved: 'Published',
      rejected: 'Rejected',
      pending: 'Pending Approval',
      Published: 'Published',
      Rejected: 'Rejected',
      'Pending Approval': 'Pending Approval',
      Draft: 'Draft',
    };
    const lifecycle = map[requested];
    if (!lifecycle) {
      return res.status(400).json({ success: false, message: 'Invalid status' });
    }

    const rejectReason = String(req.body.rejectReason || '').trim();
    if (lifecycle === 'Rejected' && !rejectReason) {
      return res.status(400).json({ success: false, message: 'Please write why the product is rejected: the seller sees this reason.' });
    }

    const product = await Product.findById(req.params.id);
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    product.lifecycle = lifecycle;
    product.status = lifecycleToLegacyStatus(lifecycle);
    product.published = lifecycle === 'Published';
    if (lifecycle === 'Rejected') {
      product.rejectReason = rejectReason;
    }
    await product.save();

    invalidateCatalog('products').catch(() => {});
    const data = await injectStock(product);
    res.status(200).json({ success: true, data });

    if (product.vendor) {
      const statusWord = lifecycle === 'Published' ? 'approved and live' : lifecycle === 'Rejected' ? 'rejected' : String(lifecycle).toLowerCase();
      notify({
        event: 'vendor.product_status',
        to: { vendorId: product.vendor },
        data: { productName: product.title || product.name, status: statusWord, note: lifecycle === 'Rejected' ? product.rejectReason : '' },
        overrides: lifecycle === 'Rejected' ? { type: 'alert' } : lifecycle === 'Published' ? { type: 'success' } : {},
        relatedId: product._id,
        relatedModel: 'Product',
      });
    }
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const submitProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ success: false, message: 'Product not found' });
    if (!canManageProduct(req.user, product)) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }
    if (!product.title && !product.name || !product.sku || !product.category || product.price == null) {
      return res.status(400).json({ success: false, message: 'Required: Title, SKU, Category, Price.' });
    }
    product.lifecycle = 'Pending Approval';
    product.status = 'pending';
    product.published = false;
    await product.save();
    invalidateCatalog('products').catch(() => {});
    res.status(200).json({ success: true, data: await injectStock(product) });

    notify({
      event: 'admin.product_pending',
      to: { admins: true },
      data: { productName: product.title || product.name, sku: product.sku, vendorName: req.user.storeName || req.user.fullName, productId: String(product._id) },
      relatedId: product._id,
      relatedModel: 'Product',
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const updateProduct = async (req, res) => {
  try {
    let product = await Product.findById(req.params.id);
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    if (!canManageProduct(req.user, product)) {
      return res.status(403).json({ success: false, message: 'Not authorized to update this product' });
    }

    const flow = applyFlowFields({ ...product.toObject(), ...req.body }, req.user.role);
    if (req.user.role === 'vendor') {
      // A vendor cannot hand the product to another seller or to the admin catalogue.
      flow.vendor = product.vendor;
      flow.admin = product.admin;
    }
    if (req.user.role === 'vendor' && flow.lifecycle === 'Published' && product.lifecycle !== 'Published') {
      flow.lifecycle = 'Pending Approval';
      flow.published = false;
      flow.status = 'pending';
    }

    const wasLifecycle = product.lifecycle;
    product = await Product.findByIdAndUpdate(req.params.id, flow, {
      new: true,
      runValidators: true
    });

    if (req.body.stock !== undefined || req.body.warehouse || req.body.trackQuantity !== undefined) {
      await syncInventory(product, req.body.stock ?? undefined, flow);
    }

    const productWithStock = await injectStock(product);
    invalidateCatalog('products').catch(() => {});
    res.status(200).json({ success: true, data: productWithStock });

    // Admin approves or rejects from the edit page (Status + Save): tell the seller,
    // exactly as the Approve / Reject buttons do.
    if (req.user.role === 'admin' && product.vendor && product.lifecycle !== wasLifecycle
      && ['Published', 'Rejected'].includes(product.lifecycle)) {
      const approved = product.lifecycle === 'Published';
      notify({
        event: 'vendor.product_status',
        to: { vendorId: product.vendor },
        data: { productName: product.title || product.name, status: approved ? 'approved and live' : 'rejected', note: approved ? '' : product.rejectReason || '' },
        overrides: { type: approved ? 'success' : 'alert' },
        relatedId: product._id,
        relatedModel: 'Product',
      });
    }
  } catch (error) {
    const problem = productSaveProblem(error);
    res.status(problem ? 400 : 500).json({ success: false, message: problem || error.message });
  }
};

const deleteProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    if (!canManageProduct(req.user, product)) {
      return res.status(403).json({ success: false, message: 'Not authorized to delete this product' });
    }

    await product.deleteOne();
    await Inventory.deleteOne({ product: req.params.id });

    invalidateCatalog('products').catch(() => {});
    res.status(200).json({ success: true, message: 'Product deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const duplicateProduct = async (req, res) => {
  try {
    const source = await Product.findById(req.params.id);
    if (!source) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }
    if (!canManageProduct(req.user, source)) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    const raw = source.toObject();
    delete raw._id;
    delete raw.id;
    delete raw.createdAt;
    delete raw.updatedAt;
    delete raw.__v;

    const baseSku = raw.sku || 'COPY';
    raw.sku = `${baseSku}-COPY-${Date.now().toString().slice(-6)}`;
    raw.name = `${raw.name || raw.title || 'Product'} (Copy)`;
    raw.title = raw.name;
    if (raw.slug) raw.slug = `${raw.slug}-copy-${Date.now().toString().slice(-4)}`;
    if (req.user.role === 'admin') {
      raw.admin = req.user._id;
      raw.lifecycle = raw.lifecycle || 'Published';
      raw.status = 'approved';
      raw.published = raw.lifecycle === 'Published';
    } else {
      raw.vendor = req.user._id;
      raw.lifecycle = 'Draft';
      raw.published = false;
      raw.status = 'pending';
    }

    const created = await Product.create(raw);
    const inv = await Inventory.findOne({ product: source._id }).lean();
    await syncInventory(created, inv?.stock ?? 0, {
      trackQuantity: inv?.trackQuantity ?? created.trackQuantity,
      warehouse: inv?.warehouse || created.warehouse,
    });
    const productWithStock = await injectStock(created);
    invalidateCatalog('products').catch(() => {});
    res.status(201).json({ success: true, data: productWithStock });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

module.exports = {
  getProducts,
  getProductCategories,
  resolveCategorySlug,
  getTopRatedProducts,
  getOfferTiles,
  getProductById,
  getRelatedProducts,
  createProduct,
  getVendorProducts,
  getAdminProducts,
  updateProductStatus,
  submitProduct,
  updateProduct,
  deleteProduct,
  duplicateProduct,
  canManageProduct,
  canCreateProduct,
  toPublicProduct,
};
