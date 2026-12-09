/**
 * Maps backend product records to the storefront shape used by ShopContext / ProductDetail.
 */
import { mediaUrl } from '../data/cloudinaryMedia';
import { stripClaimsHtml, hasClaim } from './claims';

// Products with little or no text used to get a made-up template ("Premium mitti / marble
// craftsmanship", "Trusted by families ...") even on clothes. Owner, 2 Dec 2026: no
// invented copy. The page shows only what is saved for the product.
const ensureRichCopy = (name, description, content) => ({
  description: description || '',
  content: content || description || '',
});
export function parseProductFaqs(faqs) {
  if (!faqs) return [];
  if (Array.isArray(faqs)) {
    return faqs
      .map((item) => ({
        q: item.q || item.question || '',
        a: item.a || item.answer || '',
      }))
      .filter((row) => row.q);
  }
  try {
    const parsed = JSON.parse(faqs);
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => ({
          q: item.q || item.question || '',
          a: item.a || item.answer || '',
        }))
        .filter((row) => row.q);
    }
  } catch {
    /* plain text format */
  }
  // HTML written from admin or the connector: <h3>Question</h3><p>Answer</p> ...
  // Marked html: only these are shown on the product page. The JSON rows include the
  // admin editor's sample FAQs (certificates, QR codes, lifetime guarantee), which are
  // not facts for every product.
  if (/<h[2-6][^>]*>/i.test(String(faqs))) {
    const text = (html) => String(html).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    return [...String(faqs).matchAll(/<h[2-6][^>]*>([\s\S]*?)<\/h[2-6]>([\s\S]*?)(?=<h[2-6][^>]*>|$)/gi)]
      .map((m) => ({ q: text(m[1]), a: text(m[2]), html: true }))
      .filter((row) => row.q && row.a);
  }
  const rows = [];
  String(faqs)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => {
      if (/^Q:/i.test(line)) {
        rows.push({ q: line.replace(/^Q:\s*/i, ''), a: '' });
      } else if (/^A:/i.test(line) && rows.length) {
        rows[rows.length - 1].a = line.replace(/^A:\s*/i, '');
      } else if (rows.length && !rows[rows.length - 1].a) {
        rows[rows.length - 1].a = line;
      } else {
        rows.push({ q: line, a: '' });
      }
    });
  return rows.filter((row) => row.q);
}

export function formatProductWeight(rawWeight) {
  if (rawWeight == null || rawWeight === '') return '';
  const str = String(rawWeight).trim();
  if (!str) return '';
  // If unit is already specified (e.g. "3.2 kg", "900 g", "1.5kg", "500 gm")
  if (/[a-zA-Z]/.test(str)) {
    return str;
  }
  const num = parseFloat(str.replace(/,/g, ''));
  if (isNaN(num) || num <= 0) return '';
  // If >= 1000, value is in grams -> convert to kg (e.g. 1700g -> 1.7 kg, 2500g -> 2.5 kg)
  if (num >= 1000) {
    const kg = num / 1000;
    return `${Number(kg.toFixed(2))} kg`;
  }
  // If between 100 and 999 (e.g. 250g, 500g, 750g), show in grams
  if (num >= 100) {
    return `${Number(num.toFixed(0))} g`;
  }
  // If between 1 and 99, it is already kg (e.g. 1.2 -> 1.2 kg, 3.5 -> 3.5 kg, 45 -> 45 kg)
  if (num >= 1) {
    return `${Number(num.toFixed(2))} kg`;
  }
  // If fractional kg < 1 (e.g. 0.5 -> 500 g)
  return `${Number((num * 1000).toFixed(0))} g (${Number(num.toFixed(2))} kg)`;
}

export function formatInr(n) {
  const num = typeof n === 'number' ? n : parseFloat(String(n || 0).replace(/,/g, ''));
  if (isNaN(num) || num === 0) return '₹0';
  if (Number.isInteger(num)) {
    return `₹${num.toLocaleString('en-IN')}`;
  }
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

const parseCleanPrice = (val) => {
  if (val == null || val === '') return 0;
  const num = typeof val === 'number' ? val : parseFloat(String(val).replace(/,/g, '').replace(/[^\d.]/g, ''));
  if (isNaN(num) || num <= 0) return 0;
  return Math.round(num * 100) / 100;
};

/**
 * Customer-facing product name. Some imported names carry AI/SEO leftovers
 * ("… Meta Title (45 characters): …", "Name | Keyword | Gift | Jaipurio");
 * the shopper sees only the real name — the first meaningful segment.
 */
export function cleanProductName(rawName) {
  let name = String(rawName || '').replace(/\s+/g, ' ').trim();
  if (!name) return '';
  // "<name> Meta Title (45 characters): <seo title>" → keep what comes before the note
  const note = name.search(/\b(meta\s*title|seo\s*title|meta\s*description)\b\s*(\(\s*\d+\s*characters?\s*\))?\s*:?/i);
  if (note > 0) name = name.slice(0, note).trim();
  else if (note === 0) name = name.replace(/^(meta\s*title|seo\s*title)\s*(\(\s*\d+\s*characters?\s*\))?\s*:?\s*/i, '');
  // Pipe-separated keyword stuffing → first segment
  const segments = name.split(/\s+\|\s+/).map((s) => s.trim()).filter(Boolean);
  if (segments.length > 1) name = segments[0];
  // Trailing brand suffix
  name = name.replace(/\s*[-–—|:]\s*jaipurio\s*$/i, '').replace(/[\s,:;|–—-]+$/, '').trim();
  return name || String(rawName).trim();
}

/**
 * Cleans product description HTML before it is shown:
 *  - <h1> inside the description becomes <h2> (the product title is the page's only H1)
 *  - AI placeholders such as "[specify number]" / "[Specify size options]" are removed
 *  - leftover SEO notes ("Meta Title (45 characters): …", "Meta Description: …") are dropped
 */
export function sanitizeProductHtml(html) {
  if (!html) return html;
  return String(html)
    .replace(/<h1(\s[^>]*)?>/gi, '<h2$1>')
    .replace(/<\/h1>/gi, '</h2>')
    .replace(/<(p|li|h[2-6])\b[^>]*>([\s\S]*?)<\/\1>/gi, (block, _tag, inner) =>
      /^\s*(meta\s*title|meta\s*description|seo\s*title|seo\s*description|focus\s*keyword)/i.test(inner.replace(/<[^>]+>/g, ''))
        ? ''
        : block
    )
    .replace(/\s*\[(?:specify|insert|add|enter|mention|include|your)\b[^\]]{0,60}\]/gi, '')
    .replace(/<td([^>]*)>\s*<\/td>/gi, '<td$1>—</td>')
    .replace(/<li[^>]*>\s*<\/li>/gi, '');
}

/** Canonical storefront URL path for a product: /products/<slug> (falls back to the id). */
export function productPath(product) {
  if (!product) return '/shop';
  const key = product.slug || product.seo?.general?.slug || product._id || product.id || '';
  return key ? `/products/${encodeURIComponent(String(key))}` : '/shop';
}

/**
 * Can this product be bought? Uses the API's `available` when present, else the same rule as
 * the server: out of stock when marked so, or when stock is tracked, the count is 0 and no
 * variant has stock.
 */
export function isProductAvailable(p) {
  if (!p) return false;
  if (typeof p.available === 'boolean') return p.available;
  if (String(p.stockStatus || '').toLowerCase().includes('out')) return false;
  if (p.trackQuantity !== true || p.stock == null || p.stockCounted === false) return true;
  if (Number(p.stock) > 0) return true;
  return (p.variants || []).some((v) => v && v.status !== 'Draft' && Number(v.stock) > 0);
}

export function mapApiProductToStorefront(raw) {
  if (!raw) return null;
  const listPrice = parseCleanPrice(raw.price);
  const salePrice = parseCleanPrice(raw.salePrice);
  const markedOld = parseCleanPrice(raw.oldPrice);
  // Same rule as backend utils/pricing.js effectivePrice (what checkout charges):
  // the sale price only when it is below the list price.
  const sellingPrice = salePrice > 0 && (listPrice <= 0 || salePrice < listPrice) ? salePrice : listPrice;
  const comparePrice =
    markedOld > sellingPrice
      ? markedOld
      : listPrice > sellingPrice
        ? listPrice
        : 0;
  const materialAttr = (raw.attributes || []).find((a) => a?.name === 'Material');
  const gallery = [...new Set([...(raw.images || []), raw.image, raw.featuredImage].filter(Boolean))]
    .map((src) => mediaUrl(src));
  const vendorName =
    raw.store ||
    raw.storeName ||
    raw.vendor?.storeName ||
    (typeof raw.vendor === 'string' ? raw.vendor : '') ||
    '';

  const name = cleanProductName(raw.title || raw.name || '');
  const copy = ensureRichCopy(name, stripClaimsHtml(sanitizeProductHtml(raw.description)), stripClaimsHtml(sanitizeProductHtml(raw.content)));

  const formattedWeight = formatProductWeight(raw.weight);
  const weightKgNumber = typeof raw.weight === 'number'
    ? (raw.weight >= 100 ? raw.weight / 1000 : raw.weight)
    : parseFloat(String(raw.weight || '').replace(/,/g, '')) || null;

  return {
    _id: String(raw._id || raw.id),
    name,
    title: name,
    slug: raw.slug || raw.seo?.general?.slug || '',
    seo: raw.seo || null,
    description: copy.description,
    content: copy.content || copy.description,
    price: sellingPrice,
    oldPrice: comparePrice || undefined,
    mrp: comparePrice || listPrice,
    salePrice: salePrice || undefined,
    image: gallery[0] || '',
    iconImage: mediaUrl(raw.iconImage) || gallery[0] || '',
    images: gallery.slice(1),
    video: /^https:\/\//i.test(String(raw.video || '')) ? raw.video : '',
    category: raw.category || '',
    categoryTrail: Array.isArray(raw.categoryTrail) ? raw.categoryTrail : [],
    brand: raw.brand || '',
    sku: raw.sku || '',
    tags: raw.tags || '',
    weight: formattedWeight,
    weightKg: weightKgNumber,
    length: raw.length,
    width: raw.width,
    height: raw.height,
    material: materialAttr?.value || '',
    packSize: raw.packSize || 'Standard',
    size: raw.packSize || raw.size || 'Standard',
    careInstructions: raw.careInstructions || '',
    shippingNotes: raw.shippingNotes || '',
    returnNotes: raw.returnNotes || '',
    vendor: vendorName,
    vendorId: raw.vendor?._id || raw.vendor,
    stock: raw.stock,
    stockStatus: raw.stockStatus,
    available: isProductAvailable(raw),
    minQty: Number(raw.minQty) > 0 ? Number(raw.minQty) : 1,
    maxQty: Number(raw.maxQty) > 0 ? Number(raw.maxQty) : undefined,
    warehouse: raw.warehouse,
    trackQuantity: raw.trackQuantity,
    faqs: parseProductFaqs(raw.faqs).filter((f) => !hasClaim(`${f.q} ${f.a}`)),
    attributes: raw.attributes || [],
    options: raw.options || [],
    isFeatured: Boolean(raw.isFeatured),
    bestseller: Boolean(raw.isFeatured || raw.bestseller),
    badge: raw.isFeatured || raw.bestseller ? 'bestseller' : raw.badge,
    // Real values from customer reviews — 0 / 0 until someone has reviewed the product.
    rating: Number(raw.rating) || 0,
    reviews: Number(raw.reviews) || 0,
    sellerName: raw.sellerName || '',
    sellerRating: Number(raw.sellerRating) || 0,
    sellerReviews: Number(raw.sellerReviews) || 0,
    location: 'Jaipur, Rajasthan',
    lifecycle: raw.lifecycle,
    published: raw.published,
  };
}
