import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  CreditCard,
  Eye,
  GitCompare,
  Globe,
  Heart,
  HelpCircle,
  Info,
  Layers,
  MapPin,
  MessageCircle,
  Minus,
  Package,
  Phone,
  Plus,
  RotateCcw,
  Share2,
  Shield,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Star,
  Store,
  Truck,
  Zap,
  ZoomIn,
} from 'lucide-react';
import { useShop } from '../../context/ShopContext';
import ProductCard from './ProductCard';
import { CategoryItem } from './Categories';
import { WHATSAPP_PHONE } from '../../utils/whatsapp';
import { mapApiProductToStorefront, formatInr, productPath, isProductAvailable } from '../../utils/storefrontProduct';
import { hasClaim, stripClaimsText } from '../../utils/claims';
import { absoluteUrl, breadcrumbSchema, toMetaDescription, usePageSeo, recordRobots } from '../../utils/seo';
import { useShippingSettings } from '../../utils/useShippingSettings';
import NotFound from './NotFound';
import api from '../../utils/api';
import { useCategoryTree } from '../../utils/useCategoryTree';
import { useProductPageSettings } from '../../utils/useProductPageSettings';
import ImageLightbox from '../shared/ImageLightbox';
import ReviewModal from './ReviewModal';
import { getCustomerToken } from '../../utils/customerAuth';
import { checkReviewEligibility } from '../../utils/reviewApi';
import RichContent from '../shared/RichContent';
import { ProductVideoPlayer } from '../shared/ProductVideo';
import { maxOrderQty, limitMessage } from '../../utils/orderLimits';
import { sellerLink } from '../../utils/appLinks';

// "Priya Sharma" -> "Priya S." (customers' full names are not shown publicly)
const maskName = (name) => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Customer';
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0];
};

const TRUST_ICON = {
  truck: { Icon: Truck, tone: 'bg-amber-50 text-amber-600' },
  returns: { Icon: RotateCcw, tone: 'bg-rose-50 text-[#C45C6A]' },
  shield: { Icon: ShieldCheck, tone: 'bg-emerald-50 text-emerald-600' },
  store: { Icon: Store, tone: 'bg-blue-50 text-blue-600' },
  package: { Icon: Package, tone: 'bg-orange-50 text-orange-600' },
  card: { Icon: CreditCard, tone: 'bg-violet-50 text-violet-600' },
  star: { Icon: Star, tone: 'bg-yellow-50 text-yellow-600' },
  globe: { Icon: Globe, tone: 'bg-sky-50 text-sky-600' },
};

const fillTemplate = (text, vars) =>
  String(text || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));

// Admin-saved copy may still carry decorative emoji from the old defaults.
const stripEmoji = (text) => String(text || '').replace(/[\p{Extended_Pictographic}️]/gu, '').trim();

const ProductDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const {
    products,
    addToCart,
    toggleWishlist,
    isInWishlist,
    setIsCartDrawerOpen,
  } = useShop();

  const [remoteProduct, setRemoteProduct] = useState(null);
  const [loadState, setLoadState] = useState('idle'); // idle | loading | error | ready
  const [loadError, setLoadError] = useState('');
  const [relatedProducts, setRelatedProducts] = useState([]);
  const [bestSellers, setBestSellers] = useState([]);
  const [relevantCategories, setRelevantCategories] = useState([]);
  const [relevantBlogs, setRelevantBlogs] = useState([]);
  const [activeTab, setActiveTab] = useState('description'); // 'description' | 'specifications' | 'care' | 'reviews'

  const contextProduct =
    products.find((p) => String(p._id) === String(id)) ||
    products.find((p) => p.slug && String(p.slug) === String(id)) ||
    products.find((p) => p.seo?.general?.slug && String(p.seo.general.slug) === String(id)) ||
    null;

  // Prefer full API product over minimal context list
  const product = remoteProduct || contextProduct;

  // The real seller (store name from the product) — products listed by the shop itself are sold by Jaipurio.
  const sellerId = typeof product?.vendorId === 'string' && /^[a-f0-9]{24}$/i.test(product.vendorId) ? product.vendorId : '';
  const vendor = { name: product?.vendor || product?.sellerName || '' };

  const related = relatedProducts;
  const together = related.slice(0, 4);
  // Approved customer reviews for this product, loaded from the database
  const [productReviews, setProductReviews] = useState([]);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewNote, setReviewNote] = useState(''); // why the customer can't review right now

  const startReview = async () => {
    setReviewNote('');
    if (!getCustomerToken()) {
      setReviewNote('login');
      return;
    }
    try {
      const { canReview, reason } = await checkReviewEligibility(product._id);
      if (canReview) setReviewOpen(true);
      else setReviewNote(reason === 'already-reviewed' ? 'You have already reviewed this product.' : 'Only customers who have received this product can review it.');
    } catch {
      setReviewNote('Could not check right now. Please try again in a moment.');
    }
  };

  useEffect(() => {
    if (!product?._id) {
      setProductReviews([]);
      return undefined;
    }
    let cancelled = false;
    api
      .get(`/reviews/product/${product._id}`)
      .then((res) => {
        if (cancelled) return;
        setProductReviews(
          (res.data?.data?.reviews || []).map((r) => ({
            id: r._id,
            name: maskName(r.user?.name || r.guestName),
            date: r.createdAt ? new Date(r.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '',
            comment: r.comment || r.review || '',
            rating: r.rating || 5,
          }))
        );
      })
      .catch(() => !cancelled && setProductReviews([]));
    return () => {
      cancelled = true;
    };
  }, [product?._id]);

  useEffect(() => {
    setLoadError('');
    setLoadState('loading');
  }, [id]);

  useEffect(() => {
    if (!id) return undefined;
    let cancelled = false;
    setLoadState('loading');
    api
      .get(`/products/${encodeURIComponent(id)}`)
      .then((res) => {
        if (cancelled) return;
        if (res.data?.success && res.data?.data) {
          setRemoteProduct(mapApiProductToStorefront(res.data.data));
          setLoadState('ready');
        } else if (!contextProduct) {
          setLoadError(res.data?.message || 'Product not found');
          setLoadState('error');
        } else {
          setLoadState('ready');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (contextProduct) {
          setLoadState('ready');
          return;
        }
        setLoadError(
          err?.parsedMessage ||
            err?.response?.data?.message ||
            err?.message ||
            'Could not load product'
        );
        setLoadState('error');
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  // Similar/complementary products — ranked server-side by category match,
  // shared tags and price proximity to the viewed item (see getRelatedProducts
  // in backend/controllers/productController.js) so this reads as genuine
  // cross-sell rather than "more from this seller".
  useEffect(() => {
    const productId = product?._id;
    if (!productId) {
      setRelatedProducts([]);
      return undefined;
    }
    let cancelled = false;
    api
      .get(`/products/${encodeURIComponent(productId)}/related`, { params: { limit: 8 } })
      .then((res) => {
        if (cancelled) return;
        const rows = (res.data?.data || []).map(mapApiProductToStorefront).filter(Boolean);
        setRelatedProducts(rows);
      })
      .catch(() => {
        if (!cancelled) setRelatedProducts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [product?._id]);

  // Best sellers — popularity-ranked (reviews + rating), independent of this
  // product's own category, to surface proven movers that lift cart value.
  useEffect(() => {
    let cancelled = false;
    api
      .get('/products', { params: { sort: 'popular', limit: 9 } })
      .then((res) => {
        if (cancelled) return;
        const rows = (res.data?.data?.products || [])
          .map(mapApiProductToStorefront)
          .filter((p) => p && String(p._id) !== String(product?._id))
          .slice(0, 8);
        setBestSellers(rows);
      })
      .catch(() => {
        if (!cancelled) setBestSellers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [product?._id]);

  // Relevant categories — the product's own category first, then its
  // sub-categories, siblings and parent (the neighbours a shopper would
  // browse next), topped up with the busiest other categories.
  const { categories: categoryTree } = useCategoryTree();
  useEffect(() => {
    const own = categoryTree.find((c) => c.name === product?.category);
    if (!own) {
      setRelevantCategories(categoryTree.slice(0, 8));
      return;
    }
    const related = [
      own,
      ...categoryTree.filter((c) => c.parent === own.id),
      ...categoryTree.filter((c) => own.parent && c.parent === own.parent && c.id !== own.id),
      ...categoryTree.filter((c) => c.id === own.parent),
    ];
    const seen = new Set(related.map((c) => c.id));
    const fill = categoryTree.filter((c) => !seen.has(c.id)).sort((x, y) => y.count - x.count);
    setRelevantCategories([...related, ...fill].slice(0, 8));
  }, [categoryTree, product?.category]);

  // Relevant blog posts — same category as the viewed product, via the
  // shared getRelatedBlogs endpoint (backend/controllers/blogController.js).
  useEffect(() => {
    if (!product?.category) {
      setRelevantBlogs([]);
      return undefined;
    }
    let cancelled = false;
    api
      .get('/blogs/related', { params: { category: product.category, limit: 3 } })
      .then((res) => {
        if (cancelled) return;
        setRelevantBlogs(res.data?.data || []);
      })
      .catch(() => {
        if (!cancelled) setRelevantBlogs([]);
      });
    return () => {
      cancelled = true;
    };
  }, [product?.category]);

  // Old /product/<id> links and id-based URLs move to the canonical /products/<slug> address.
  useEffect(() => {
    if (!product?.slug) return;
    const want = productPath(product);
    const here = window.location.pathname;
    if (decodeURIComponent(here) !== decodeURIComponent(want)) {
      navigate(`${want}${window.location.search}`, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product?.slug]);

  // SEO: title/description/canonical/Open Graph + Product and Breadcrumb JSON-LD.
  const seoGeneral = product?.seo?.general || {};
  const seoTitle = seoGeneral.metaTitle || product?.seo?.social?.ogTitle || product?.name || '';
  const seoDescription = stripClaimsText(seoGeneral.metaDescription || product?.seo?.social?.ogDescription || product?.description || '');
  const canonicalPath = product ? productPath(product) : undefined;
  const shipping = useShippingSettings();
  const productSchema = useMemo(() => {
    if (!product) return null;
    const custom = product.seo?.advanced?.schemaMarkup;
    if (custom && custom.trim()) return custom.trim();
    const url = absoluteUrl(productPath(product));
    const outOfStock = !isProductAvailable(product);
    // product.price is the effective price (sale price when below list), the amount checkout charges.
    const price = Number(product.price) || 0;
    const sellerName = (typeof product.vendor === 'string' && product.vendor) || product.sellerName || 'Jaipurio';
    // Only from the saved delivery settings (Admin → Logistics), the same values checkout uses.
    const shippingDetails = shipping.loaded
      ? {
          '@type': 'OfferShippingDetails',
          shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'IN' },
          shippingRate: {
            '@type': 'MonetaryAmount',
            currency: 'INR',
            value: String(shipping.freeDeliveryThreshold > 0 && price >= shipping.freeDeliveryThreshold ? 0 : shipping.deliveryCharge),
          },
        }
      : undefined;
    return {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: product.name,
      image: [product.image, ...(product.images || [])].filter(Boolean).map((src) => absoluteUrl(src)),
      description: toMetaDescription(seoDescription, 300),
      sku: product.sku || undefined,
      brand: { '@type': 'Brand', name: product.brand || 'Jaipurio' },
      offers: {
        '@type': 'Offer',
        url,
        priceCurrency: 'INR',
        price: String(price),
        availability: outOfStock ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
        itemCondition: 'https://schema.org/NewCondition',
        seller: { '@type': 'Organization', name: sellerName },
        ...(shippingDetails ? { shippingDetails } : {}),
        // From the published returns page (/return-policy): returns within 14 days of delivery (#231).
        hasMerchantReturnPolicy: {
          '@type': 'MerchantReturnPolicy',
          applicableCountry: 'IN',
          returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
          merchantReturnDays: 14,
        },
      },
      ...(product.reviews > 0
        ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: String(product.rating), reviewCount: String(product.reviews) } }
        : {}),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product, shipping]);
  usePageSeo({
    ready: !!product,
    title: seoTitle,
    description: seoDescription,
    canonical: seoGeneral.canonicalUrl || undefined,
    path: canonicalPath,
    image: product?.image,
    type: 'product',
    robots: recordRobots(product?.seo),
    jsonLd: product
      ? [
          productSchema,
          breadcrumbSchema([
            { name: 'Home', path: '/' },
            { name: 'Shop', path: '/shop' },
            ...(product.category ? [{ name: String(product.category), path: `/shop?category=${encodeURIComponent(product.category)}` }] : []),
            { name: product.name, path: canonicalPath },
          ]),
        ]
      : null,
  });

  const images = useMemo(() => {
    if (!product) return [];
    const list = [product.image, ...(product.images || [])].filter(Boolean);
    return [...new Set(list)].slice(0, 10);
  }, [product]);

  const sizes = useMemo(() => {
    if (!product) return [];
    const base = Number(product.price);
    const was = Number(product.oldPrice || 0);
    const off = was > base ? Math.round(((was - base) / was) * 100) : 0;
    const label = product.packSize || product.size || 'Standard';
    return [{ label, now: base, was: was || base, off, popular: true }];
  }, [product]);

  const finishOptions = useMemo(() => {
    if (!product) return ['Natural finish'];
    const primary = product.material || 'Natural finish';
    const extras = ['Polished clay', 'Natural finish'].filter((opt) => opt !== primary);
    return [primary, ...extras].slice(0, 3);
  }, [product]);

  const [imgIndex, setImgIndex] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
  // Admin-editable copy and toggles (Appearance → Product Page).
  const pageCfg = useProductPageSettings();
  // Saved admin items too: any item with a claim the owner removed (2 Dec 2026) is not shown.
  // Only values this product really has (no "Handmade Craft" / "Jaipurio Heritage" stand-ins).
  const specRows = [
    ['Material', product?.material || ''],
    ['Brand', product?.brand || ''],
    ['Origin', product?.location || ''],
    ['Artisan House', vendor?.name || '', sellerId && vendor?.name ? `/store/${sellerId}` : ''],
    ['Weight', product?.weight || (product?.weightKg ? `${product.weightKg} kg` : '')],
    ['Dimensions (L×W×H)', [product?.length, product?.width, product?.height].filter(Boolean).join(' × ')],
    ['SKU Code', product?.sku || product?._id || ''],
  ].filter(([, value]) => value);
  // A short description gets this product's own facts underneath (category, material, size, seller).
  const descText = String(product?.content || product?.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const factRows = descText.length < 400
    ? [
      ['Category', product?.category || ''],
      ...specRows.filter(([label]) => ['Material', 'Weight', 'Dimensions (L×W×H)', 'Artisan House'].includes(label)).map(([l, v]) => [l, v]),
    ].filter(([, v]) => v)
    : [];
  const careText = stripClaimsText(String(product?.careInstructions || '').replace(/<[^>]+>/g, ' ')).trim();
  const shippingText = stripClaimsText(String(product?.shippingNotes || '').replace(/<[^>]+>/g, ' ')).trim();
  const trustItems = (pageCfg.trust.items || []).filter((item) => !hasClaim(`${item.title || ''} ${item.text || ''}`));
  // Highlight bullets are shared by every product, so material claims come from
  // the product itself: "{material}" (or the old fixed "Makrana Marble /
  // Terracotta Clay" line) becomes this product's material, or is dropped.
  const highlightPoints = (pageCfg.highlights.points || [])
    .filter(Boolean)
    .map((point) => {
      const isMaterialLine = point.includes('{material}') || /makrana marble\s*\/\s*terracotta/i.test(point);
      if (!isMaterialLine) return point;
      const material = String(product?.material || '').trim();
      return material ? `Material: ${material}` : '';
    })
    .filter(Boolean)
    .filter((point) => !hasClaim(point));
  const [sizeIndex, setSizeIndex] = useState(0);
  const [finish, setFinish] = useState('');
  const [pack, setPack] = useState(1);
  // Starts at the product's minimum (1 when none is set), so Add to cart / Buy now work on the first tap.
  const minQty = Math.max(1, Number(product?.minQty) || 1);
  const [qty, setQty] = useState(minQty);
  const [qtyMsg, setQtyMsg] = useState('');
  const [pin, setPin] = useState('');
  const [pinMsg, setPinMsg] = useState('');
  const [toast, setToast] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
    setImgIndex(0);
    setSizeIndex(0);
    setPack(1);
    setQty(Math.max(1, Number(product?.minQty) || 1));
    setQtyMsg('');
    setFinish(product?.material || 'Natural finish');
    setPinMsg('');
  }, [product?._id, product?.material, product?.minQty]);

  if (!product) {
    if (loadState === 'error') {
      return <NotFound title="Product not found" message={loadError || 'This product is no longer available.'} />;
    }
    return (
      <div className="min-h-[50vh] flex items-center justify-center p-12 text-sm text-gray-500 font-sans">
        Loading piece…
      </div>
    );
  }

  const liked = isInWishlist(product._id);
  const selected = sizes[sizeIndex] || sizes[0];
  const unitPrice = selected.now;
  const originalPrice = selected.was > selected.now ? selected.was : (product.oldPrice || 0);
  const discountPercent = originalPrice > unitPrice ? Math.round(((originalPrice - unitPrice) / originalPrice) * 100) : 0;
  // Products carry a stock status, not a count — never show a made-up number.
  const stockCount = Number(product.stockCount || product.quantity) || 0;
  const outOfStock = !isProductAvailable(product);

  const shareUrl = typeof window !== 'undefined' ? window.location.href : '';
  const shareText = encodeURIComponent(`${product.name} ${shareUrl}`);

  // No more than the seller's maximum per order or the stock left (QA 11 Dec 2026).
  const incQty = () => {
    const max = maxOrderQty(product);
    if ((qty + 1) * (pack || 1) > max) {
      setQtyMsg(limitMessage(product));
      return;
    }
    setQty((n) => n + 1);
    setQtyMsg('');
  };

  // Quantity starts at the minimum; nothing is added when the product is out of stock.
  const needsQty = () => {
    if (outOfStock) {
      setQtyMsg('This product is out of stock.');
      return true;
    }
    if (qty * (pack || 1) > maxOrderQty(product)) {
      setQtyMsg(limitMessage(product));
      return true;
    }
    if (qty >= minQty) return false;
    setQtyMsg(`Please select at least ${minQty}.`);
    return true;
  };

  const add = () => {
    if (needsQty()) return;
    if (addToCart(product, qty * pack, { silent: true }) === false) return;
    setToast(true);
    setIsCartDrawerOpen?.(true);
    setTimeout(() => setToast(false), 6000);
  };

  const buyNow = () => {
    if (needsQty()) return;
    // Already the most allowed in the bag: go on to checkout with it.
    addToCart(product, qty * pack, { silent: true });
    navigate('/checkout');
  };

  const copyLink = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="w-full bg-white text-[#2B1E1A] font-sans pb-16">
      {/* Dynamic Style for clean rich HTML content & full-width tables */}
      <style>{`
        .pdp-full-html {
          font-family: 'Poppins', 'DM Sans', system-ui, sans-serif;
          font-size: 14.5px;
          line-height: 1.75;
          color: #374151;
        }
        .pdp-full-html p {
          margin: 0 0 1em;
        }
        .pdp-full-html h2 {
          font-family: 'Playfair Display', Georgia, serif;
          font-size: 1.45rem;
          font-weight: 700;
          color: #1F2937;
          margin: 1.5em 0 0.6em;
          border-bottom: 2px solid #F3F4F6;
          padding-bottom: 0.35em;
        }
        .pdp-full-html h3 {
          font-family: 'Playfair Display', Georgia, serif;
          font-size: 1.2rem;
          font-weight: 700;
          color: #1F2937;
          margin: 1.3em 0 0.5em;
        }
        .pdp-full-html h4 {
          font-size: 1.05rem;
          font-weight: 600;
          color: #1F2937;
          margin: 1.1em 0 0.4em;
        }
        .pdp-full-html ul {
          margin: 0 0 1.1em;
          padding-left: 1.4em;
          list-style: disc;
        }
        .pdp-full-html li {
          margin-bottom: 0.45em;
        }
        .pdp-full-html table {
          width: 100% !important;
          border-collapse: separate;
          border-spacing: 0;
          margin: 1.5em 0;
          font-size: 13.5px;
          background: #FFFFFF;
          border: 1px solid #E5E7EB;
          border-radius: 8px;
          overflow: hidden;
          box-shadow: 0 1px 3px rgba(0,0,0,0.04);
        }
        .pdp-full-html th, .pdp-full-html td {
          border-bottom: 1px solid #E5E7EB;
          border-right: 1px solid #E5E7EB;
          padding: 10px 16px;
          text-align: left;
        }
        .pdp-full-html th:last-child, .pdp-full-html td:last-child {
          border-right: none;
        }
        .pdp-full-html tbody tr:last-child td {
          border-bottom: none;
        }
        .pdp-full-html th {
          background-color: #F9FAFB;
          font-weight: 600;
          color: #111827;
        }
        .pdp-full-html tbody tr:nth-child(even) td {
          background-color: #FAFAFA;
        }
        .pdp-full-html strong, .pdp-full-html b {
          color: #1F2937;
          font-weight: 600;
        }
        .pdp-full-html a {
          color: #B45309;
          text-decoration: underline;
        }
        .pdp-full-html ol {
          margin: 0 0 1.1em;
          padding-left: 1.4em;
          list-style: decimal;
        }
        .pdp-full-html blockquote {
          margin: 1.2em 0;
          padding: 0.75em 1.1em;
          border-left: 3px solid #E5E7EB;
          color: #4B5563;
          background: #F9FAFB;
        }
        .pdp-full-html hr {
          border: none;
          border-top: 1px solid #E5E7EB;
          margin: 1.5em 0;
        }
        .pdp-full-html img {
          max-width: 100%;
          height: auto;
          border-radius: 10px;
          margin: 1.25em 0;
        }
      `}</style>

      {/* Top Floating Action Header Bar (matches Image 4 & 5 top bar) */}
      <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-gray-100 shadow-xs hidden md:block">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={images[0]}
              alt={product.name}
              className="w-9 h-9 rounded-md object-cover border border-gray-200 shrink-0"
            />
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-semibold text-gray-900 truncate max-w-md">
                {product.name}
              </h2>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-gray-400">Category: {product.category || 'Handicrafts'}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="text-right">
              <div className="flex items-baseline gap-2">
                <span className="text-base font-bold text-[#E5A835] sm:text-[#C45C6A]">
                  ₹{Number(unitPrice).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </span>
                {originalPrice > unitPrice && (
                  <span className="text-xs text-gray-400 line-through">
                    ₹{Number(originalPrice).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                  </span>
                )}
              </div>
            </div>

            {outOfStock ? (
              <button type="button" disabled className="px-4 py-1.5 bg-gray-200 text-gray-500 text-xs font-bold rounded-md cursor-not-allowed">
                Out of stock
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={add}
                  className="px-4 py-1.5 bg-[#F59E0B] hover:bg-[#D97706] text-white text-xs font-bold rounded-md shadow-xs transition-colors flex items-center gap-1.5"
                >
                  <ShoppingCart size={13} />
                  Add to cart
                </button>
                <button
                  type="button"
                  onClick={buyNow}
                  className="px-4 py-1.5 bg-[#111827] hover:bg-black text-white text-xs font-bold rounded-md shadow-xs transition-colors"
                >
                  Buy Now
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Main Container */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4">
        {/* Breadcrumb */}
        <nav className="flex items-center gap-2 text-xs text-gray-500 mb-4 overflow-x-auto py-1 whitespace-nowrap">
          <Link to="/" className="hover:text-[#8B2E3A]">Home</Link>
          <span>/</span>
          <Link to="/shop" className="hover:text-[#8B2E3A]">Shop</Link>
          <span>/</span>
          {(product.categoryTrail?.length
            ? product.categoryTrail.map((c) => c.title)
            : product.category
              ? [product.category]
              : []
          ).map((title) => (
            <React.Fragment key={title}>
              <Link to={`/shop?category=${encodeURIComponent(title)}`} className="hover:text-[#8B2E3A]">
                {title}
              </Link>
              <span>/</span>
            </React.Fragment>
          ))}
          <span className="text-gray-800 font-medium truncate max-w-[280px]">{product.name}</span>
        </nav>

        {/* Top Product Section: 3-Column Responsive Grid (Gallery + Center Buy Box + Right Trust Column) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start mb-12">
          {/* Column 1: Image Gallery (5 cols on Desktop) */}
          <div className="lg:col-span-5 flex flex-col-reverse md:flex-row gap-3">
            {/* Thumbnails strip */}
            {images.length > 1 && (
              <div className="flex md:flex-col gap-2 overflow-x-auto md:overflow-y-auto max-h-[460px] scrollbar-none shrink-0 py-1">
                {images.map((src, i) => (
                  <button
                    key={src + i}
                    type="button"
                    onClick={() => setImgIndex(i)}
                    className={`w-14 h-14 md:w-16 md:h-16 rounded-lg overflow-hidden border-2 transition-all shrink-0 bg-gray-50 ${
                      i === imgIndex ? 'border-[#8B2E3A] ring-1 ring-[#8B2E3A]/40' : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <img
                      src={src}
                      alt={`${product.name} — view ${i + 1}`}
                      className="w-full h-full object-contain bg-white"
                      loading="lazy"
                      decoding="async"
                    />
                  </button>
                ))}
              </div>
            )}

            {/* Main Image Frame */}
            <div className="relative w-full aspect-square md:aspect-[4/4.2] rounded-2xl overflow-hidden bg-white border border-gray-200 shadow-xs group flex-1">
              {/* Badges */}
              <div className="absolute top-3 left-3 z-10 flex flex-col gap-1.5">
                {(product.badge === 'bestseller' || product.bestseller) && (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#8B2E3A] text-white uppercase tracking-wider shadow-xs">
                    Hot Sale
                  </span>
                )}
                {discountPercent > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#C45C6A] text-white shadow-xs">
                    −{discountPercent}%
                  </span>
                )}
              </div>

              {/* Prev / Next Arrows */}
              {images.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous image"
                    onClick={() => setImgIndex((i) => (i - 1 + images.length) % images.length)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-white/90 shadow-md flex items-center justify-center text-gray-700 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-white"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    type="button"
                    aria-label="Next image"
                    onClick={() => setImgIndex((i) => (i + 1) % images.length)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-white/90 shadow-md flex items-center justify-center text-gray-700 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-white"
                  >
                    <ChevronRight size={18} />
                  </button>
                </>
              )}

              <img
                src={images[imgIndex]}
                alt={product.name}
                loading="eager"
                decoding="async"
                fetchPriority="high"
                onClick={() => pageCfg.zoomEnabled && setZoomOpen(true)}
                className={`w-full h-full object-contain p-2 ${pageCfg.zoomEnabled ? 'cursor-zoom-in' : ''}`}
              />
              {pageCfg.zoomEnabled && (
                <button
                  type="button"
                  onClick={() => setZoomOpen(true)}
                  className="absolute bottom-3 right-3 z-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/95 shadow-md text-[11px] font-semibold text-gray-800 hover:bg-white"
                  aria-label="Zoom image"
                >
                  <ZoomIn size={14} />
                  Zoom
                </button>
              )}
            </div>
            {zoomOpen && (
              <ImageLightbox
                images={images}
                index={imgIndex}
                onIndexChange={setImgIndex}
                onClose={() => setZoomOpen(false)}
                alt={product.name}
              />
            )}
          </div>

          {/* Column 2: Product Info & Actions (4 cols on Desktop / Main Center) */}
          <div className="lg:col-span-4 flex flex-col space-y-4">
            <div>
              <div className="text-xs font-semibold text-[#8B2E3A] uppercase tracking-wider mb-1">
                {product.brand || vendor?.name || 'Jaipurio Heritage'}
              </div>
              <h1 className="font-sans text-lg sm:text-[22px] font-semibold text-[#2B1E1A] leading-snug tracking-normal">
                {product.name}
              </h1>
            </div>

            {/* Rating */}
            {pageCfg.showRating && product.reviews > 0 && (
            <div className="flex items-center gap-2 text-xs text-gray-600">
              <div className="flex items-center text-amber-500">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star
                    key={i}
                    size={14}
                    fill={i < Math.round(product.rating) ? 'currentColor' : 'none'}
                  />
                ))}
              </div>
              <span className="font-semibold text-gray-800">{product.rating}</span>
              <span className="text-gray-400">•</span>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('reviews');
                  document.getElementById('pdp-tabs-section')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="text-[#8B2E3A] hover:underline"
              >
                ({product.reviews} {product.reviews === 1 ? 'review' : 'reviews'})
              </button>
            </div>
            )}

            {/* Price Section */}
            <div className="flex items-baseline gap-3 pt-1 border-t border-gray-100">
              <span className="text-2xl sm:text-3xl font-bold text-[#E5A835] sm:text-[#C45C6A]">
                ₹{Number(unitPrice).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
              </span>
              {originalPrice > unitPrice && (
                <span className="text-base text-gray-400 line-through">
                  ₹{Number(originalPrice).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </span>
              )}
              {discountPercent > 0 && (
                <span className="px-2 py-0.5 text-xs font-bold text-emerald-700 bg-emerald-100 rounded-md">
                  {discountPercent}% OFF
                </span>
              )}
            </div>

            {/* Short Highlights / Key bullet points if available */}
            {pageCfg.highlights.enabled && (
              <div className="text-xs text-gray-600 leading-relaxed bg-white p-3 rounded-xl border border-gray-200 space-y-1">
                {stripEmoji(pageCfg.highlights.title) && <p className="font-semibold text-gray-800">{stripEmoji(pageCfg.highlights.title)}</p>}
                {highlightPoints.length > 0 && (
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-gray-600">
                    {highlightPoints.map((point) => (
                      <li key={point}>{point}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* Stock Availability Pill (matching Image 5) */}
            {pageCfg.stock.enabled && (
              <div
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold border w-fit ${
                  outOfStock ? 'bg-rose-50 text-rose-700 border-rose-300' : 'bg-emerald-50 text-emerald-700 border-emerald-300'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${outOfStock ? 'bg-rose-500' : 'bg-emerald-500'}`}></span>
                <span>
                  {outOfStock
                    ? 'Out of stock'
                    : stockCount > 0
                      ? fillTemplate(pageCfg.stock.label, { count: stockCount })
                      : 'In stock'}
                </span>
              </div>
            )}

            {/* Size & Finish Options if present */}
            {sizes.length > 1 && (
              <div className="space-y-1.5 pt-2">
                <label className="text-xs font-semibold text-gray-700">Size: {selected.label}</label>
                <div className="flex flex-wrap gap-2">
                  {sizes.map((size, idx) => (
                    <button
                      key={size.label}
                      type="button"
                      onClick={() => setSizeIndex(idx)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                        idx === sizeIndex
                          ? 'border-[#8B2E3A] bg-[#8B2E3A]/5 text-[#8B2E3A]'
                          : 'border-gray-200 text-gray-700 hover:border-gray-300'
                      }`}
                    >
                      {size.label} - {formatInr(size.now)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Quantity + Add to Cart + Buy Now Buttons (matching Image 5) */}
            <div className="space-y-3 pt-2">
              {!outOfStock && <div className="flex items-center gap-3">
                <span className="text-xs font-semibold text-gray-700">Quantity:</span>
                <div className="flex items-center border border-gray-300 rounded-lg overflow-hidden bg-white shadow-xs">
                  <button
                    type="button"
                    onClick={() => setQty((n) => Math.max(minQty, n - 1))}
                    className="w-8 h-9 flex items-center justify-center text-gray-600 hover:bg-gray-100 transition-colors"
                  >
                    <Minus size={14} />
                  </button>
                  <span className="w-10 text-center text-xs font-bold text-gray-800">{qty}</span>
                  <button
                    type="button"
                    onClick={incQty}
                    className="w-8 h-9 flex items-center justify-center text-gray-600 hover:bg-gray-100 transition-colors"
                  >
                    <Plus size={14} />
                  </button>
                </div>
              </div>}
              {qtyMsg && <p className="text-xs font-medium text-red-600 -mt-1">{qtyMsg}</p>}

              {/* Action Buttons */}
              {outOfStock && (
                <div className="pt-1 space-y-2">
                  <button type="button" disabled className="w-full py-2.5 px-4 bg-gray-200 text-gray-500 text-xs sm:text-sm font-bold rounded-lg cursor-not-allowed">
                    Currently out of stock
                  </button>
                  <Link to="/contact" className="block w-full text-center py-2.5 px-4 border border-[#6F241D] text-[#6F241D] hover:bg-[#6F241D] hover:text-white text-xs sm:text-sm font-bold rounded-lg transition-colors">
                    Ask us when it is back
                  </Link>
                </div>
              )}
              <div className={`grid grid-cols-2 gap-3 pt-1 ${outOfStock ? 'hidden' : ''}`}>
                <button
                  type="button"
                  onClick={add}
                  className="w-full py-2.5 px-4 bg-[#F59E0B] hover:bg-[#D97706] text-white text-xs sm:text-sm font-bold rounded-lg shadow-sm transition-all flex items-center justify-center gap-2 active:scale-[0.98]"
                >
                  <ShoppingCart size={16} />
                  Add to cart
                </button>
                <button
                  type="button"
                  onClick={buyNow}
                  className="w-full py-2.5 px-4 bg-[#111827] hover:bg-black text-white text-xs sm:text-sm font-bold rounded-lg shadow-sm transition-all flex items-center justify-center gap-2 active:scale-[0.98]"
                >
                  Buy Now
                </button>
              </div>
              {toast && (
                <div className="text-center text-xs font-semibold text-emerald-600 animate-fade-in">
                  ✓ Added to cart.{' '}
                  <Link to="/checkout" className="underline text-[#6F241D]">Go to checkout →</Link>
                </div>
              )}
            </div>

            {/* Wishlist & Compare & Share Links */}
            <div className="grid grid-cols-2 gap-x-3 gap-y-3 sm:flex sm:flex-wrap sm:items-center sm:justify-between pt-3 border-t border-gray-100 text-xs text-gray-600">
              <div className="contents sm:flex sm:items-center sm:gap-4">
                {pageCfg.actions.wishlist && (
                <button
                  type="button"
                  onClick={() => toggleWishlist(product)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap hover:text-[#8B2E3A] font-medium transition-colors"
                >
                  <Heart
                    size={15}
                    className={liked ? 'fill-rose-500 text-rose-500' : 'text-gray-500'}
                  />
                  <span>{liked ? 'Saved' : 'Wishlist'}</span>
                </button>
                )}
                {pageCfg.actions.share && (
                <button
                  type="button"
                  onClick={copyLink}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap hover:text-[#8B2E3A] font-medium transition-colors"
                >
                  {copied ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} />}
                  <span>{copied ? 'Link Copied' : 'Share'}</span>
                </button>
                )}
              </div>

              <div className="contents sm:flex sm:items-center sm:gap-4">
                {pageCfg.actions.whatsapp && (
                <a
                  href={`https://wa.me/${String(pageCfg.actions.whatsappNumber || WHATSAPP_PHONE).replace(/\D/g, '')}?text=${encodeURIComponent(fillTemplate(pageCfg.actions.whatsappMessage, { product: product.name }))}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 whitespace-nowrap text-emerald-600 hover:text-emerald-700 font-semibold"
                >
                  <MessageCircle size={15} className="shrink-0" />
                  Ask on WhatsApp
                </a>
                )}
                {pageCfg.actions.call && (
                <a
                  href={`tel:+${String(pageCfg.actions.callNumber || WHATSAPP_PHONE).replace(/\D/g, '')}`}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap text-[#8B2E3A] hover:text-[#6F241D] font-semibold"
                >
                  <Phone size={15} className="shrink-0" />
                  Call Us
                </a>
                )}
              </div>
            </div>

            {/* Pincode checker */}
            {pageCfg.delivery.enabled && (
            <div className="pt-2">
              <div className="bg-gray-50 p-3 rounded-xl border border-gray-200">
                <label className="block text-[11px] font-semibold text-gray-700 mb-1.5">
                  {pageCfg.delivery.title}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder={pageCfg.delivery.placeholder}
                    className="flex-1 min-w-0 w-full px-3 py-1.5 bg-white border border-gray-300 rounded-lg text-xs focus:outline-none focus:border-[#8B2E3A]"
                    inputMode="numeric"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setPinMsg(
                        pin.length === 6
                          ? pageCfg.delivery.successMessage
                          : 'Please enter a valid 6-digit pincode.'
                      )
                    }
                    className="shrink-0 px-4 py-1.5 bg-gray-900 hover:bg-black text-white text-xs font-semibold rounded-lg transition-colors"
                  >
                    Check
                  </button>
                </div>
                {pinMsg && (
                  <p className="mt-1.5 text-[11px] font-medium text-emerald-700 leading-tight">
                    {pinMsg}
                  </p>
                )}
              </div>
            </div>
            )}
          </div>

          {/* Column 3: Trust & Vendor Box (3 cols on Desktop / Right Sidebar matching Image 5) */}
          <div className="lg:col-span-3 space-y-4">
            {/* Vendor card */}
            {pageCfg.vendorCard.enabled && (
              <div className="bg-[#FAF6EE] p-4 rounded-2xl border border-[#E8D4B5] text-center space-y-2">
                <span className="text-xs text-gray-500">{pageCfg.vendorCard.text}</span>
                {(() => {
                  // In the customer app this opens the seller app on Play Store (QA 11 Dec 2026).
                  const target = sellerLink(pageCfg.vendorCard.link || '/vendor/register');
                  const cls = 'block text-sm font-bold text-[#A94E2C] hover:text-[#6F241D] hover:underline';
                  return target.external ? (
                    <a href={target.href} target="_blank" rel="noreferrer" className={cls}>{pageCfg.vendorCard.linkText}</a>
                  ) : (
                    <Link to={target.href} className={cls}>{pageCfg.vendorCard.linkText}</Link>
                  );
                })()}
              </div>
            )}

            {/* Trust features — admin-managed list */}
            {pageCfg.trust.enabled && trustItems.length > 0 && (
              <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-xs space-y-4">
                {trustItems.map((item, i) => {
                  const { Icon, tone } = TRUST_ICON[item.icon] || TRUST_ICON.store;
                  return (
                    <div key={`${item.title}-${i}`} className={`flex items-start gap-3 ${i > 0 ? 'border-t border-gray-100 pt-3' : ''}`}>
                      <div className={`w-9 h-9 rounded-full ${tone} flex items-center justify-center shrink-0`}>
                        <Icon size={18} />
                      </div>
                      <div>
                        <h4 className="text-xs font-bold text-gray-900">{item.title}</h4>
                        {item.text && <p className="text-[11px] text-gray-500">{item.text}</p>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Full-Width Section: Tab Navigation & Detailed Specifications (matching Image 4) */}
        <div id="pdp-tabs-section" className="mt-8 pt-8 border-t border-gray-200">
          {/* Tab Headers */}
          <div className="flex border-b border-gray-200 gap-8 overflow-x-auto scrollbar-none mb-6">
            <button
              type="button"
              onClick={() => setActiveTab('description')}
              className={`pb-3 text-sm sm:text-base font-bold transition-all relative whitespace-nowrap ${
                activeTab === 'description'
                  ? 'text-[#8B2E3A] border-b-2 border-[#8B2E3A]'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              Description
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('specifications')}
              className={`pb-3 text-sm sm:text-base font-bold transition-all relative whitespace-nowrap ${
                activeTab === 'specifications'
                  ? 'text-[#8B2E3A] border-b-2 border-[#8B2E3A]'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              Detailed Specifications
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('care')}
              className={`pb-3 text-sm sm:text-base font-bold transition-all relative whitespace-nowrap ${
                activeTab === 'care'
                  ? 'text-[#8B2E3A] border-b-2 border-[#8B2E3A]'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              Care & Delivery
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('reviews')}
              className={`pb-3 text-sm sm:text-base font-bold transition-all relative whitespace-nowrap ${
                activeTab === 'reviews'
                  ? 'text-[#8B2E3A] border-b-2 border-[#8B2E3A]'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              Reviews ({product.reviews || productReviews.length || 0})
            </button>
          </div>

          {/* Tab 1: Description (Full Width HTML Content matching Image 4) */}
          {activeTab === 'description' && (
            <div className="w-full space-y-6">
              {product.video ? (
                <section className="w-full max-w-3xl">
                  <h2 className="text-lg font-bold text-gray-900 font-serif mb-3">Product video</h2>
                  <ProductVideoPlayer url={product.video} title={`${product.name} video`} />
                </section>
              ) : null}
              <RichContent
                className="pdp-full-html w-full overflow-x-auto"
                html={product.content || product.description || ''}
              />
              {factRows.length > 0 && (
                <section className="w-full max-w-4xl">
                  <h2 className="text-lg font-bold text-gray-900 font-serif mb-3">About this piece</h2>
                  <ul className="space-y-1 text-sm text-gray-700">
                    {factRows.map(([label, value]) => (
                      <li key={label}><span className="font-semibold">{label}:</span> {value}</li>
                    ))}
                  </ul>
                </section>
              )}
              {/* Product FAQs written as HTML (the faqs field), shown as plain text. */}
              {product.faqs?.some((f) => f.html && f.q && f.a) && (
                <section className="w-full max-w-4xl">
                  <h2 className="text-lg font-bold text-gray-900 font-serif mb-3">Questions about this product</h2>
                  <div className="space-y-4">
                    {product.faqs.filter((f) => f.html && f.q && f.a).map((f) => (
                      <div key={f.q}>
                        <h3 className="text-sm sm:text-base font-semibold text-gray-900">{f.q}</h3>
                        <p className="mt-1 text-sm text-gray-700 leading-relaxed">{f.a}</p>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* Tab 2: Specifications Table */}
          {activeTab === 'specifications' && (
            <div className="w-full max-w-4xl space-y-4">
              <h3 className="text-lg font-bold text-gray-900 font-serif">Product Specifications</h3>
              <div className="overflow-hidden border border-gray-200 rounded-xl bg-white shadow-xs">
                <table className="w-full text-left text-xs sm:text-sm border-collapse">
                  <tbody>
                    {specRows.map(([label, value, to]) => (
                      <tr key={label} className="border-b border-gray-100 last:border-b-0">
                        <td className="py-3 px-4 font-semibold text-gray-700 bg-gray-50 w-1/3">{label}</td>
                        <td className={`py-3 px-4 text-gray-800 ${label === 'SKU Code' ? 'font-mono text-xs' : ''}`}>
                          {to ? <Link to={to} className="font-semibold text-[#8B2E3A] hover:underline">{value}</Link> : value}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Tab 3: Care & Delivery */}
          {activeTab === 'care' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Only this product's own care and shipping text; no template copy. */}
              {careText && (
                <div className="bg-[#FAF6EE] p-6 rounded-2xl border border-[#E8D4B5]">
                  <h4 className="text-base font-bold text-[#6F241D] mb-3 flex items-center gap-2">
                    <Shield size={18} /> Care Instructions
                  </h4>
                  <p className="text-xs sm:text-sm text-gray-700 leading-relaxed">{careText}</p>
                </div>
              )}

              {shippingText && (
                <div className="bg-[#FAF6EE] p-6 rounded-2xl border border-[#E8D4B5]">
                  <h4 className="text-base font-bold text-[#6F241D] mb-3 flex items-center gap-2">
                    <Truck size={18} /> Shipping & Transit
                  </h4>
                  <p className="text-xs sm:text-sm text-gray-700 leading-relaxed">{shippingText}</p>
                </div>
              )}
              {!careText && !shippingText && (
                <p className="text-xs sm:text-sm text-gray-700 leading-relaxed md:col-span-2">
                  Delivery time and charges are shown at checkout. For care or packing questions about this piece,{' '}
                  <Link to="/contact" className="underline text-[#6F241D]">contact us</Link>.
                </p>
              )}
            </div>
          )}

          {/* Tab 4: Reviews */}
          {activeTab === 'reviews' && (
            <div className="w-full space-y-6">
              <div className="flex flex-col sm:flex-row items-center gap-6 p-6 bg-gray-50 rounded-2xl border border-gray-200">
                {product.reviews > 0 ? (
                  <div className="text-center sm:text-left">
                    <div className="text-4xl font-bold text-gray-900">{product.rating}</div>
                    <div className="flex items-center justify-center sm:justify-start text-amber-500 my-1">
                      {Array.from({ length: 5 }).map((_, i) => (
                        <Star key={i} size={16} fill={i < Math.round(product.rating) ? 'currentColor' : 'none'} />
                      ))}
                    </div>
                    <p className="text-xs text-gray-500">
                      Based on {product.reviews} customer {product.reviews === 1 ? 'review' : 'reviews'}
                    </p>
                  </div>
                ) : (
                  <p className="text-sm text-gray-500 py-2">No reviews yet for this product.</p>
                )}
                <div className="sm:ml-auto text-center sm:text-right">
                  <button
                    type="button"
                    onClick={startReview}
                    className="px-5 py-2.5 rounded-lg bg-[#6F241D] hover:bg-[#5A1C17] text-white text-xs sm:text-sm font-bold transition-colors"
                  >
                    Write a review
                  </button>
                  {reviewNote === 'login' ? (
                    <p className="text-xs text-gray-500 mt-2">
                      Please{' '}
                      <Link to="/login" className="font-semibold text-[#8B2E3A] underline">log in</Link>{' '}
                      to write a review.
                    </p>
                  ) : (
                    reviewNote && <p className="text-xs text-gray-500 mt-2 max-w-[260px]">{reviewNote}</p>
                  )}
                </div>
              </div>
              {reviewOpen && (
                <ReviewModal
                  product={{ _id: product._id, name: product.name, image: images[0] }}
                  onClose={() => setReviewOpen(false)}
                />
              )}

              <div className="space-y-3">
                {productReviews.map((rev) => (
                  <div key={rev.id || rev.name} className="p-4 bg-white border border-gray-200 rounded-xl space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-xs text-gray-900">{rev.name}</span>
                        <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                          Verified Buyer
                        </span>
                      </div>
                      <span className="text-xs text-gray-400">{rev.date}</span>
                    </div>
                    <div className="flex text-amber-500">
                      {Array.from({ length: rev.rating }).map((_, i) => (
                        <Star key={i} size={13} fill="currentColor" />
                      ))}
                    </div>
                    <p className="text-xs sm:text-sm text-gray-700">{rev.comment}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Similar & Complementary Products — cross-sell rail to lift cart value */}
        {related.length > 0 && (
          <div className="mt-14 pt-8 border-t border-gray-200">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-lg sm:text-xl font-bold font-serif text-[#6F241D]">
                  Complete the Look
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Similar picks that pair well with this piece
                </p>
              </div>
              <Link to="/shop" className="text-xs font-semibold text-[#8B2E3A] hover:underline shrink-0">
                View All →
              </Link>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3 sm:gap-4">
              {related.map((item) => (
                <ProductCard key={item._id} product={item} />
              ))}
            </div>
          </div>
        )}

        {/* Best Sellers — proven movers, shown regardless of this product's own category */}
        {bestSellers.length > 0 && (
          <div className="mt-14 pt-8 border-t border-gray-200">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-lg sm:text-xl font-bold font-serif text-[#6F241D]">
                  Our Best Sellers
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Customer favourites worth adding to your cart
                </p>
              </div>
              <Link to="/shop" className="text-xs font-semibold text-[#8B2E3A] hover:underline shrink-0">
                View All →
              </Link>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3 sm:gap-4">
              {bestSellers.map((item) => (
                <ProductCard key={item._id} product={item} />
              ))}
            </div>
          </div>
        )}

        {/* Relevant Categories — live taxonomy, current category pinned first */}
        {relevantCategories.length > 0 && (
          <div className="mt-14 pt-8 border-t border-gray-200">
            <h3 className="text-lg sm:text-xl font-bold font-serif text-[#6F241D] mb-4">
              Explore Related Categories
            </h3>
            <div className="flex flex-nowrap justify-start gap-3 sm:gap-5 lg:gap-6 overflow-x-auto pb-1">
              {relevantCategories.map((cat) => (
                <CategoryItem large key={cat.id || cat.name} cat={{ name: cat.name, title: cat.name, slug: cat.slug, image: cat.image }} />
              ))}
            </div>
          </div>
        )}

        {/* Relevant Blogs — same category guides/stories, drives discovery + SEO */}
        {relevantBlogs.length > 0 && (
          <div className="mt-14 pt-8 border-t border-gray-200">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg sm:text-xl font-bold font-serif text-[#6F241D]">
                From the Journal
              </h3>
              <Link to="/blog" className="text-xs font-semibold text-[#8B2E3A] hover:underline shrink-0">
                View All →
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {relevantBlogs.map((post) => (
                <Link
                  key={post._id}
                  to={`/blog/${post.slug || post._id}`}
                  className="group bg-white rounded-xl overflow-hidden border border-gray-200 hover:shadow-md transition-all"
                >
                  <div className="aspect-[16/10] overflow-hidden bg-gray-50">
                    <img
                      src={post.image}
                      alt={post.title}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </div>
                  <div className="p-3">
                    <h4 className="text-sm font-semibold text-gray-900 line-clamp-2 leading-snug group-hover:text-[#8B2E3A]">
                      {post.title}
                    </h4>
                    <p className="text-xs text-gray-500 mt-1 line-clamp-2">{post.excerpt}</p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Mobile Sticky Action Bar */}
      <div className={`jp-hide-typing md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-gray-200 p-3 shadow-lg flex items-center gap-3 ${outOfStock ? 'hidden' : ''}`}>
        {qtyMsg && (
          <p className="absolute bottom-full left-0 right-0 bg-red-50 border-t border-red-200 px-3 py-1.5 text-xs font-medium text-red-600">
            {qtyMsg}
          </p>
        )}
        <div className="flex items-center border border-gray-300 rounded-lg overflow-hidden bg-white shrink-0">
          <button
            type="button"
            onClick={() => setQty((n) => Math.max(minQty, n - 1))}
            className="w-8 h-8 flex items-center justify-center text-gray-600"
          >
            <Minus size={13} />
          </button>
          <span className="w-8 text-center text-xs font-bold">{qty}</span>
          <button
            type="button"
            onClick={incQty}
            className="w-8 h-8 flex items-center justify-center text-gray-600"
          >
            <Plus size={13} />
          </button>
        </div>
        <button
          type="button"
          onClick={add}
          className="flex-1 py-2.5 bg-[#F59E0B] text-white text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 shadow-sm"
        >
          <ShoppingCart size={15} /> Add to Cart
        </button>
        <button
          type="button"
          onClick={buyNow}
          className="flex-1 py-2.5 bg-[#111827] text-white text-xs font-bold rounded-lg shadow-sm"
        >
          Buy Now
        </button>
      </div>
    </div>
  );
};

export default ProductDetail;
