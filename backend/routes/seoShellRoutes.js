// GET /api/seo-shell?path=/products/<slug>
// nginx sends storefront page requests here and serves the answer as the page HTML
// (with plain index.html as the fallback if this fails). See utils/seoShell.js.

const express = require('express');
const mongoose = require('mongoose');
const { renderShell, withGaTag, paragraphs, plainText } = require('../utils/seoShell');
const { categoriesForSitemap } = require('../utils/sitemapCategories');
const { stripClaimsHtml, stripClaimsText } = require('../utils/claims');
const { stripNetworkLinks } = require('../utils/stripNetworkLinks');
const { ratingsFor } = require('../utils/ratings');
const { isIndexableRequest } = require('../utils/siteHost');
const redirects = require('../services/redirects');
const indexNow = require('../services/indexNow');
const contentEvents = require('../services/contentEvents');
// unitPriceFromProduct(p) without a size = effectivePrice(p): the price checkout charges.
const { unitPriceFromProduct: effectivePrice } = require('../utils/pricing');

const router = express.Router();

const SITE_URL = (process.env.SITE_URL || 'https://jaipurio.in').replace(/\/$/, '');
const SHELL_URL = process.env.WEB_SHELL_URL || 'http://jaipurio-web/index.html';
const { LIVE_PRODUCT } = require('../utils/liveProduct');
const SLUG = /^[A-Za-z0-9_-]{1,200}$/;

// Same fixed slugs as frontend App.jsx (/about -> CmsPage slug="about-us" ...).
const FIXED_CMS = { '/about': 'about-us', '/about-us': 'about-us', '/privacy-policy': 'privacy-policy', '/return-policy': 'refund-policy' };
// First path segments that are app screens, never CMS pages.
const APP_SEGMENTS = new Set(['login', 'register', 'signup', 'checkout', 'orders', 'wishlist', 'affiliate', 'reviews', 'profile', 'location', 'contact', 'cart', 'compare', 'notifications', 'vendor', 'vendors', 'admin', 'customer', 'products', 'product', 'shop', 'blog', 'blogs', 'journal', 'home', 'ships-to', 'store', 'brands', 'brand', 'category', 'product-categories']);

let shellCache = { html: '', at: 0 };
async function getShell(fetchImpl = fetch) {
  if (shellCache.html && Date.now() - shellCache.at < 60_000) return shellCache.html;
  const res = await fetchImpl(SHELL_URL, { headers: { Accept: 'text/html' } });
  if (!res.ok) throw new Error(`shell ${res.status}`);
  const html = await res.text();
  if (!/<div id="root">/i.test(html)) throw new Error('shell without #root');
  shellCache = { html, at: Date.now() };
  return html;
}

// Contact details exactly as components/user/ContactPage.jsx shows them. The address is the
// footer's (frontend/src/data/footerDefaults.js), also on the privacy policy and the Google Business Profile.
const STREET_ADDRESS = '133-134, Flat No. F1, Jandu 4 Apartment, Ashok Nagar, Niwaru Road';
const CONTACT = { phone: '+91 9929949258', email: 'info@jaipurio.com', address: `${STREET_ADDRESS}, Jaipur, Rajasthan 302012` };
// Who runs the site: only the details the contact page already prints.
const ORGANIZATION = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'Jaipurio',
  url: SITE_URL,
  logo: `${SITE_URL}/jaipurio_logo.png`,
  email: CONTACT.email,
  telephone: CONTACT.phone,
  address: { '@type': 'PostalAddress', streetAddress: STREET_ADDRESS, addressLocality: 'Jaipur', addressRegion: 'Rajasthan', postalCode: '302012', addressCountry: 'IN' },
  contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', telephone: CONTACT.phone, email: CONTACT.email },
};

const SCREENS = {
  '/login': { title: 'Sign In', h1: 'Sign in to Jaipurio', description: 'Sign in to your Jaipurio account to see your orders, wishlist and saved details.' },
  '/register': { title: 'Create Account', h1: 'Create your Jaipurio account', description: 'Create a Jaipurio account to place orders, save a wishlist and track your handicraft purchases.' },
  '/orders': { title: 'My Orders', h1: 'My Orders', description: 'See your Jaipurio orders and their delivery status after you sign in.' },
  '/wishlist': { title: 'My Wishlist', h1: 'My Wishlist', description: 'Your saved Jaipurio products, kept in one place after you sign in.' },
  '/profile': { title: 'My Profile', h1: 'My Profile', description: 'Manage your Jaipurio account details and addresses after you sign in.' },
  '/checkout': { title: 'Checkout', h1: 'Checkout', description: 'Review your Jaipurio cart and complete your order with secure payment.' },
};

const productLink = (p) => ({ href: `/products/${p.slug}`, text: p.name || p.title });
const usable = (s) => typeof s === 'string' && SLUG.test(s);

// Home and /shop list the same categories on every request: keep them 5 minutes.
let catCache = { rows: null, at: 0, models: null };
// Any product / category change empties it at once (services/contentEvents.js).
contentEvents.onChange(({ type }) => {
  if (type === 'product' || type === 'category' || type === 'vendor') catCache = { rows: null, at: 0, models: null };
});

/** A record's own SEO settings say noindex (seo.advanced.noIndex or seo.general.robots). */
const seoNoindex = (r) => Boolean(r && (r.seo?.advanced?.noIndex || /noindex/i.test(r.seo?.general?.robots || '')));
async function liveCategories(m) {
  if (catCache.rows && catCache.models === m && Date.now() - catCache.at < 300_000) return catCache.rows;
  const rows = await loadCategories(m);
  catCache = { rows, at: Date.now(), models: m };
  return rows;
}

async function loadCategories(m) {
  const [all, ids, names] = await Promise.all([
    m.Category.find({ isActive: { $ne: false } }).select('title slug isActive parent sortOrder').lean(),
    m.Product.distinct('categoryIds', LIVE_PRODUCT),
    m.Product.distinct('category', LIVE_PRODUCT),
  ]);
  return categoriesForSitemap(all, ids, names).filter((c) => usable(c.slug));
}

// Opening line of /shop (Shop.jsx shows the same text under the H1).
const SHOP_INTRO = 'Browse the full Jaipurio catalogue: marble idols, terracotta and mitti pottery, home decor, jewellery and gifts handcrafted by Rajasthani artisans.';

const abs = (u) => (/^https?:/i.test(u) ? u : `${SITE_URL}${String(u).startsWith('/') ? '' : '/'}${u}`);

// From the published returns page and the "14-Day Returns" the storefront shows (#231).
const RETURN_DAYS = 14;

/** Same rule as productController isProductAvailable: out when marked so, or tracked stock is 0 with no variant stock. */
const productInStock = (p) => {
  if (String(p.stockStatus || '').toLowerCase().includes('out')) return false;
  if (p.trackQuantity !== true || p.stockCounted === false) return true;
  if (Number(p.stock) > 0) return true;
  return (p.variants || []).some((v) => v && v.status !== 'Draft' && Number(v.stock) > 0);
};

/**
 * Product JSON-LD from the product record, same fields as ProductDetail.jsx. null when the record has no price.
 * `offer`: { sellerName, shipping: { deliveryCharge, freeDeliveryThreshold } | null } from the database.
 */
function productSchema(p, name, path, description, offer = {}, rating = null) {
  const custom = p.seo?.advanced?.schemaMarkup;
  if (typeof custom === 'string' && custom.trim()) {
    try { return JSON.parse(custom); } catch { return null; }
  }
  if (!Number.isFinite(Number(p.price))) return null;
  const images = [p.image, ...(p.images || [])].filter(Boolean).map(abs);
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: plainText(name),
    image: images.length ? images : undefined,
    description: plainText(description).slice(0, 300) || undefined,
    sku: p.sku || undefined,
    brand: { '@type': 'Brand', name: p.brand || 'Jaipurio' },
    offers: {
      '@type': 'Offer',
      url: `${SITE_URL}${path}`,
      priceCurrency: 'INR',
      // What checkout charges (sale price when below the list price).
      price: String(effectivePrice(p)),
      availability: productInStock(p) ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@type': 'Organization', name: offer.sellerName || 'Jaipurio' },
      hasMerchantReturnPolicy: {
        '@type': 'MerchantReturnPolicy',
        applicableCountry: 'IN',
        returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
        merchantReturnDays: RETURN_DAYS,
      },
      ...(offer.shipping
        ? {
            shippingDetails: {
              '@type': 'OfferShippingDetails',
              shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'IN' },
              shippingRate: {
                '@type': 'MonetaryAmount',
                currency: 'INR',
                value: String(
                  offer.shipping.freeDeliveryThreshold > 0 && effectivePrice(p) >= offer.shipping.freeDeliveryThreshold
                    ? 0
                    : offer.shipping.deliveryCharge
                ),
              },
            },
          }
        : {}),
    },
    // Only from approved reviews (utils/ratings.js); left out when nobody has reviewed yet.
    ...(rating && rating.reviews > 0 && rating.rating > 0
      ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: String(rating.rating), reviewCount: String(rating.reviews) } }
      : {}),
  };
}

/**
 * Stock count (Inventory), seller store name (Vendor) and delivery charges (Settings) for the
 * product schema. Each is read only when that model is there; missing data is left out.
 */
async function offerFacts(p, m) {
  const out = { sellerName: p.storeName || '', shipping: null };
  try {
    if (m.Inventory) {
      const inv = await m.Inventory.findOne({ product: p._id }).select('stock trackQuantity').lean();
      if (inv) {
        p.stock = Number(inv.stock) || 0;
        if (typeof inv.trackQuantity === 'boolean') p.trackQuantity = inv.trackQuantity;
      } else if (p.stock == null) {
        p.stockCounted = false; // count never entered: not "0 left" (same rule as the API)
      }
    }
    if (!out.sellerName && p.vendor && m.Vendor && mongoose.Types.ObjectId.isValid(String(p.vendor))) {
      const v = await m.Vendor.findById(p.vendor).select('storeName').lean();
      out.sellerName = (v && v.storeName) || '';
    }
    if (m.Settings) {
      const st = await m.Settings.findOne({}).select('deliveryCharge freeDeliveryThreshold').lean();
      if (st && st.deliveryCharge != null) {
        out.shipping = { deliveryCharge: Number(st.deliveryCharge) || 0, freeDeliveryThreshold: Number(st.freeDeliveryThreshold) || 0 };
      }
    }
  } catch {
    // schema without these extras is better than no page
  }
  return out;
}

/** Page values for a storefront path, from the database. null = leave the shell as it is. */
async function pageFor(path, m, query = '') {
  const clean = String(path || '/').split('?')[0].replace(/\/+$/, '') || '/';
  const q = new URLSearchParams(String(query || '').replace(/^\?/, ''));
  const parts = clean.split('/').filter(Boolean);

  // "/" is the splash screen of the app, but it is the address people and tools open first.
  // It gets the same title, H1, canonical (/) and schema as the storefront home.
  if (clean === '/') {
    const cats = await liveCategories(m);
    return {
      // Same values as components/user/Home.jsx
      title: 'Jaipurio | Marble Idols, Mitti Pottery & Rajasthani Crafts',
      description: 'Shop authentic handcrafted marble idols and temples, terracotta and mitti pottery, home decor, jewellery and gifts from Jaipur artisans. Pan-India delivery, secure payments.',
      path: '/',
      h1: 'Jaipurio: Handcrafted Marble Idols, Mitti Pottery and Rajasthani Handicrafts',
      jsonLd: [
        ORGANIZATION,
        { '@context': 'https://schema.org', '@type': 'WebSite', name: 'Jaipurio', url: SITE_URL },
      ],
      text: [
        'Shop authentic handcrafted marble idols and temples, terracotta and mitti pottery, home decor, jewellery and gifts from Jaipur artisans. Pan-India delivery, secure payments.',
        `Jaipurio, ${CONTACT.address}. Call ${CONTACT.phone} or email ${CONTACT.email}.`,
      ],
      links: [
        ...cats.map((c) => ({ href: `/product-categories/${c.slug}`, text: c.title })),
        { href: '/shop', text: 'Shop all products' },
        { href: '/blog', text: 'Blog' },
        { href: '/contact', text: 'Contact us' },
        { href: `tel:${CONTACT.phone.replace(/\s/g, '')}`, text: `Call ${CONTACT.phone}` },
      ],
    };
  }

  if (clean === '/contact') {
    return {
      // Same values as components/user/ContactPage.jsx
      title: 'Contact Jaipurio | Customer Support',
      description: 'Get help with orders, returns, bulk and custom handicraft requests. Call, WhatsApp or email the Jaipurio team in Jaipur.',
      path: '/contact',
      h1: 'Contact Us',
      text: [
        'Questions about an order, a custom piece or selling on Jaipurio? Write to us.',
        `Store: ${CONTACT.address}.`,
        `Phone: ${CONTACT.phone}. Email: ${CONTACT.email}.`,
      ],
      jsonLd: [ORGANIZATION],
      links: [
        { href: `tel:${CONTACT.phone.replace(/\s/g, '')}`, text: `Call ${CONTACT.phone}` },
        { href: `mailto:${CONTACT.email}`, text: CONTACT.email },
        { href: '/', text: 'Home' },
        { href: '/shop', text: 'Shop' },
      ],
    };
  }

  // Sign-in and account screens: same titles as the React pages, kept out of the index.
  const screen = SCREENS[clean];
  if (screen) return { ...screen, path: clean, noindex: screen.noindex !== false, h1: screen.h1 };

  if (clean === '/shop') {
    const cats = await liveCategories(m);
    // Same rules as Shop.jsx: search, offers, price and sort views are noindex; a category
    // filter (/shop?category=Jewellery) has its canonical on /product-categories/<slug>
    // (#232, #233: Google saw /shop?category=Jewellery as its own page with the /shop title).
    if (q.get('search') || q.get('offers') === '1' || q.get('maxPrice') || q.get('sort')) {
      return { title: 'Shop Handcrafted Rajasthani Products Online', description: SHOP_INTRO, path: '/shop', h1: 'Authentic Rajasthani Pottery & Crafts', noindex: true };
    }
    const catName = q.get('category');
    const cat = catName ? cats.find((c) => String(c.title).toLowerCase() === catName.toLowerCase()) : null;
    if (cat) {
      return {
        title: `Buy Handcrafted ${cat.title} Online`,
        description: `Shop authentic handcrafted ${String(cat.title).toLowerCase()} from Jaipur artisans on Jaipurio. Genuine products, secure payments and pan-India delivery.`,
        path: `/product-categories/${cat.slug}`,
        h1: `${cat.title} Collection`,
        links: [{ href: `/product-categories/${cat.slug}`, text: cat.title }],
      };
    }
    return {
      // Same values as components/user/Shop.jsx with no filter
      title: 'Shop Handcrafted Rajasthani Products Online',
      description: SHOP_INTRO,
      path: '/shop',
      h1: 'Authentic Rajasthani Pottery & Crafts',
      // The same opening line the page shows under the H1 (#720, #322).
      text: [SHOP_INTRO],
      links: cats.map((c) => ({ href: `/product-categories/${c.slug}`, text: c.title })),
    };
  }

  if ((parts[0] === 'products' || parts[0] === 'product') && parts.length === 2) {
    const key = decodeURIComponent(parts[1]);
    const or = [{ slug: key }];
    if (mongoose.Types.ObjectId.isValid(key)) or.push({ _id: key });
    const p = await m.Product.findOne({ $and: [LIVE_PRODUCT, { $or: or }] })
      .select('name title slug description image images category categoryRef seo price salePrice sku brand stockStatus trackQuantity variants.stock variants.status vendor storeName')
      .lean();
    if (!p) return null;
    const offer = await offerFacts(p, m);
    // Same links a visitor sees: breadcrumb (Home / Shop / category) and the
    // related row, here the other live products in the same category.
    const cat = p.categoryRef && mongoose.Types.ObjectId.isValid(String(p.categoryRef))
      ? await m.Category.findOne({ _id: p.categoryRef, isActive: { $ne: false } }).select('title slug').lean()
      : p.category
        ? await m.Category.findOne({ title: p.category, isActive: { $ne: false } }).select('title slug').lean()
        : null;
    const productLinks = [{ href: '/', text: 'Home' }, { href: '/shop', text: 'Shop' }];
    if (cat && usable(cat.slug)) {
      productLinks.push({ href: `/product-categories/${cat.slug}`, text: cat.title });
      const same = await m.Product.find({ $and: [LIVE_PRODUCT, { _id: { $ne: p._id } }, { $or: [{ categoryIds: cat._id }, { category: cat.title }] }] })
        .select('name title slug')
        .sort({ updatedAt: -1 })
        .limit(9)
        .lean();
      productLinks.push(...same.filter((r) => usable(r.slug) && r.slug !== p.slug).slice(0, 8).map(productLink));
    }
    const g = p.seo?.general || {};
    const name = p.name || p.title;
    const path = `/products/${encodeURIComponent(p.slug || p._id)}`;
    const desc = g.metaDescription || p.seo?.social?.ogDescription || p.description || '';
    let rating = null;
    try {
      rating = (await ratingsFor(m.Review, [p._id])).get(String(p._id)) || null;
    } catch {
      rating = null; // no rating is better than no page
    }
    return {
      // Same values as components/user/ProductDetail.jsx
      title: g.metaTitle || p.seo?.social?.ogTitle || name,
      // Owner, 2 Dec 2026: claims he called untrue never reach the page (same filter as the app).
      description: stripClaimsText(plainText(g.metaDescription || p.seo?.social?.ogDescription || p.description || '')),
      path,
      canonical: g.canonicalUrl || undefined,
      noindex: Boolean(p.seo?.advanced?.noIndex || /noindex/i.test(g.robots || '')),
      image: p.image,
      type: 'product',
      h1: name,
      text: paragraphs(stripClaimsHtml(p.description), 4000),
      jsonLd: [
        productSchema(p, name, path, desc, offer, rating),
        {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { name: 'Home', path: '/' },
            { name: 'Shop', path: '/shop' },
            ...(cat && usable(cat.slug) ? [{ name: cat.title, path: `/product-categories/${cat.slug}` }] : []),
            { name, path },
          ].map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: `${SITE_URL}${it.path}` })),
        },
      ],
      links: productLinks,
    };
  }

  if (parts[0] === 'product-categories' && parts.length === 2 && usable(parts[1])) {
    const c = await m.Category.findOne({ slug: parts[1], isActive: { $ne: false } }).select('title slug description seo').lean();
    if (!c) return null;
    const products = await m.Product.find({ $and: [LIVE_PRODUCT, { $or: [{ categoryIds: c._id }, { category: c.title }] }] })
      .select('name title slug')
      .sort({ updatedAt: -1 })
      // Every product of the category is linked (was 60), so none is an orphan (#221, #319).
      .limit(300)
      .lean();
    return {
      // Same values as components/user/Shop.jsx for a category
      title: `Buy Handcrafted ${c.title} Online`,
      description: `Shop authentic handcrafted ${String(c.title).toLowerCase()} from Jaipur artisans on Jaipurio. Genuine products, secure payments and pan-India delivery.`,
      path: `/product-categories/${c.slug}`,
      h1: `${c.title} Collection`,
      text: paragraphs(c.description, 2000),
      links: products.filter((p) => usable(p.slug)).map(productLink),
      // Row 913 (5 Dec 2026): a category with no live product (e.g. /product-categories/home-decor)
      // is an empty page: noindex. It is already out of the sitemap (sitemapCategories) and the
      // menus (getProductCategories lists only categories with products). No redirect.
      ...(products.length && !seoNoindex(c) ? {} : { noindex: true }),
    };
  }

  if (clean === '/blog') {
    // All published posts are linked here (the app pages them 12 at a time), so no post is an orphan (#221, #319).
    const posts = await m.Blog.find({ status: 'Published' }).select('title slug').sort({ createdAt: -1 }).limit(1000).lean();
    return {
      // Same values as components/user/BlogSection.jsx
      title: 'Jaipurio Blog: Rajasthani Craft Guides, Care Tips & Gifting Ideas',
      description: 'Read guides on marble idols, terracotta and mitti pottery, Rajasthani jewellery and home decor: how they are made, how to care for them and what to gift.',
      path: '/blog',
      h1: 'Craft stories & buying guides',
      links: posts.filter((b) => usable(b.slug)).map((b) => ({ href: `/blog/${b.slug}`, text: b.title })),
    };
  }

  if ((parts[0] === 'blog' || parts[0] === 'journal') && parts.length === 2 && usable(parts[1])) {
    // Same lookup as the blog page (and /api/blogs/exists): slug, Mongo id or old numeric id.
    // An id URL gets the article's own title and its canonical on the slug URL, not the
    // site-wide default title and description (Owner's Work #457, #460, #464, #468).
    const key = parts[1];
    const by = /^[0-9a-fA-F]{24}$/.test(key) ? { _id: key } : /^\d+$/.test(key) ? { $or: [{ legacyId: Number(key) }, { slug: key }] } : { slug: key };
    const b = await m.Blog.findOne({ ...by, status: 'Published' })
      .select('title slug excerpt description content image seo seoTitle seoDescription author createdAt updatedAt quickAnswer')
      .lean();
    if (!b || !usable(b.slug)) return null;
    const path = `/blog/${b.slug}`;
    // No links to the owner's other sites in the page (owner, 5 Dec 2026).
    b.content = stripNetworkLinks(b.content);
    b.description = stripNetworkLinks(b.description);
    b.excerpt = stripNetworkLinks(b.excerpt);
    const excerpt = b.excerpt || b.description || '';
    // The "Quick Answer" box the page shows above the article (BlogDetail.jsx), in the server HTML too.
    const qa = b.quickAnswer || {};
    const quick = [qa.heading, qa.summary, ...(qa.points || [])].map((t) => plainText(t || '')).filter(Boolean);
    return {
      // Same values as components/user/BlogDetail.jsx
      title: b.seo?.general?.metaTitle || b.seoTitle || b.title,
      description: b.seo?.general?.metaDescription || b.seoDescription || excerpt || b.content,
      path,
      image: b.image,
      type: 'article',
      noindex: seoNoindex(b),
      h1: b.title,
      text: [...quick, ...paragraphs(b.content, 12000)],
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'BlogPosting',
          headline: plainText(b.title),
          image: b.image ? [/^https?:/i.test(b.image) ? b.image : `${SITE_URL}${b.image.startsWith('/') ? '' : '/'}${b.image}`] : undefined,
          datePublished: b.createdAt || undefined,
          dateModified: b.updatedAt || b.createdAt || undefined,
          author: { '@type': 'Organization', name: b.author || 'Jaipurio' },
          publisher: { '@type': 'Organization', name: 'Jaipurio', logo: { '@type': 'ImageObject', url: `${SITE_URL}/jaipurio_logo.png` } },
          mainEntityOfPage: `${SITE_URL}${path}`,
        },
      ],
      links: [{ href: '/blog', text: 'All articles' }],
    };
  }

  const cmsSlug = FIXED_CMS[clean] || (parts.length === 1 && usable(parts[0]) && !APP_SEGMENTS.has(parts[0]) ? parts[0] : null);
  if (cmsSlug) {
    const pg = await m.Page.findOne({ slug: cmsSlug, status: 'Published' }).select('name slug description content seoTitle seoDescription seo').lean();
    if (!pg) return null;
    return {
      // Same values as components/user/CmsPage.jsx
      title: pg.seoTitle || pg.name,
      description: pg.seoDescription || pg.description || pg.content,
      // /about and /return-policy show the about-us / refund-policy pages: canonical on that
      // page's own URL (the one in the sitemap), so the pair is not two competing pages.
      path: FIXED_CMS[clean] ? `/${cmsSlug}` : clean,
      noindex: seoNoindex(pg),
      h1: pg.name,
      text: paragraphs(pg.content, 12000),
    };
  }

  return null;
}

/**
 * Paths that only exist when a database record exists: a product, a category, or a
 * single-segment CMS page. When the record is missing these get a real 404 (the shell
 * still renders, so the React "not found" screen shows). App screens, fixed CMS routes
 * with React fallbacks, and everything else keep 200.
 */
function isRecordPath(path) {
  const clean = String(path || '/').split('?')[0].replace(/\/+$/, '') || '/';
  const parts = clean.split('/').filter(Boolean);
  if ((parts[0] === 'products' || parts[0] === 'product' || parts[0] === 'product-categories') && parts.length === 2) return true;
  // A missing or draft blog post is a 404 too.
  if ((parts[0] === 'blog' || parts[0] === 'journal') && parts.length === 2) return true;
  if (parts.length === 1 && !FIXED_CMS[clean] && !APP_SEGMENTS.has(parts[0])) return true;
  return false;
}

let models = null;
const MODELS = () =>
  models ||
  (models = {
    Product: require('../models/productModel'),
    Category: require('../models/categoryModel'),
    Blog: require('../models/blogModel'),
    Page: require('../models/pageModel'),
    Review: require('../models/reviewModel'),
    CityPage: require('../models/cityPageModel'),
    Inventory: require('../models/inventoryModel'),
    Vendor: require('../models/vendorModel'),
    Settings: require('../models/settingsModel'),
  });

/** City pages (/shop/<slug>) are drawn by the app; the shell only adds noindex when the page is not indexable. */
async function cityNoindex(path, m) {
  const parts = String(path || '').split('?')[0].split('/').filter(Boolean);
  if (parts[0] !== 'shop' || parts.length !== 2 || !SLUG.test(parts[1]) || !m.CityPage) return false;
  const cp = await m.CityPage.findOne({ slug: parts[1].toLowerCase() }).select('status indexable').lean();
  return Boolean(cp && (cp.status !== 'Published' || cp.indexable === false));
}

const ROBOTS_META = '<meta name="robots" content="noindex, follow" />';
const addRobotsMeta = (html) => (/<meta name="robots"/i.test(html) ? html : html.replace(/<\/head>/i, `    ${ROBOTS_META}\n  </head>`));

// GA4 ID from Admin > Settings > Website Tracking, re-read once a minute.
let gaCache = { id: '', at: 0 };
async function gaId() {
  if (Date.now() - gaCache.at < 60_000) return gaCache.id;
  const s = await require('../models/settingsModel').findOne().select('googleAnalyticsId').lean();
  gaCache = { id: (s && s.googleAnalyticsId) || '', at: Date.now() };
  return gaCache.id;
}

router.get('/api/seo-shell', async (req, res) => {
  let shell = '';
  try {
    shell = await getShell();
  } catch {
    // nginx falls back to index.html on a 5xx
    return res.status(502).type('text/plain').send('shell unavailable');
  }
  let html = shell;
  let status = 200;
  const path = String(req.get('x-shell-path') || req.query.path || '/');
  const query = String(req.get('x-shell-query') || '');
  indexNow.noteRequest(req, isIndexableRequest);
  // Redirects saved in admin / by a slug change: answered before any page is drawn.
  try {
    const hit = await redirects.lookup(path);
    if (hit) {
      const to = hit.to.startsWith('/') && query ? `${hit.to}${hit.to.includes('?') ? '&' : '?'}${query}` : hit.to;
      return res.set('Cache-Control', 'no-cache').redirect(hit.status, to);
    }
  } catch {
    // no redirect map: serve the page
  }
  let noindex = false;
  try {
    const models = MODELS();
    const page = await pageFor(path, models, query);
    if (page) {
      html = renderShell(shell, page, SITE_URL);
      noindex = Boolean(page.noindex);
    }
    // A missing product/category/blog/CMS page is a real 404, not a 200 "soft 404".
    else if (isRecordPath(path)) status = 404;
    else if (await cityNoindex(path, models)) {
      html = addRobotsMeta(html);
      noindex = true;
    }
  } catch {
    // Database trouble: never turn a real page into a 404.
    html = shell;
  }
  if (noindex) res.set('X-Robots-Tag', 'noindex, follow');
  try {
    html = withGaTag(html, await gaId(), req.hostname);
  } catch {
    // no tag is better than no page
  }
  res.status(status).set('Cache-Control', 'no-cache').type('text/html').send(html);
});

module.exports = router;
module.exports.pageFor = pageFor;
module.exports.getShell = getShell;
module.exports.isRecordPath = isRecordPath;
module.exports.seoNoindex = seoNoindex;
module.exports.cityNoindex = cityNoindex;
