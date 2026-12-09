import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import EcommerceLayout from './EcommerceLayout';
import SeoEditorPanel, { normalizeSeoState } from './SeoEditorPanel';
import AdminCkEditor from './AdminCkEditor';
import MediaGalleryModal from './MediaGalleryModal';
import MediaUrlInsertModal from './MediaUrlInsertModal';
import { fetchAdminProducts, fetchProductById, isMongoId, saveProduct, duplicateProduct } from '../../../utils/marketplaceApi';
import { liveEcommerceList, fetchCategoryAttributes } from '../../../utils/ecommerceApi';
import { categoryService } from '../../../services/categoryService';
import { productPublicBase, productPublicUrl } from '../../../utils/siteUrl';
import api from '../../../utils/api';
import { shortId } from '../../../utils/shortId';
import ProductVideoField from '../../shared/ProductVideo';
import {
  FiSave,
  FiCheck,
  FiCopy,
  FiPlus,
  FiTrash2,
  FiSearch,
  FiRotateCcw,
  FiInfo
} from 'react-icons/fi';

const parseFaqsFromProduct = (raw) => {
  if (!raw) return null;
  let rows = raw;
  if (typeof raw === 'string') {
    try {
      rows = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(rows) || !rows.length) return null;
  return rows.map((f, i) => ({
    id: f.id || i + 1,
    question: f.question || f.q || '',
    answer: f.answer || f.a || '',
  }));
};

const slugify = (text = '') =>
  String(text)
    .toLowerCase()
    .trim()
    .replace(/['"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);

const parseMoney = (v) => Number(String(v ?? '').replace(/,/g, '').replace(/[^\d.]/g, '')) || 0;

/** Cartesian product of { attributeId, name, values[] } entries into variant attribute combinations. */
const generateVariantCombinations = (variantAxes) => {
  const axes = variantAxes.filter((a) => Array.isArray(a.values) && a.values.length);
  if (!axes.length) return [];
  return axes.reduce(
    (combos, axis) =>
      combos.flatMap((combo) =>
        axis.values.map((value) => [...combo, { attribute: axis.attributeId, name: axis.name, value }])
      ),
    [[]]
  );
};

const variantSkuSuffix = (attrs) =>
  attrs
    .map((a) => String(a.value).replace(/[^a-zA-Z0-9]+/g, '').slice(0, 4).toUpperCase())
    .join('-');

export const AdminEcommerceProductEdit = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const productId = id || 'create';
  const isCreate = !id || id === 'create';

  // State management for product details
  const [mongoId, setMongoId] = useState(null);
  // Every field starts empty: on edit it is filled from the saved product, on create the
  // admin types it. No sample values (they used to leak into saved products).
  const [loadError, setLoadError] = useState('');
  const [loaded, setLoaded] = useState(Boolean(isCreate));
  const [name, setName] = useState('');
  const [permalink, setPermalink] = useState('');
  const [status, setStatus] = useState('Published');
  const [store, setStore] = useState('');
  const [isFeatured, setIsFeatured] = useState(false);
  const [brand, setBrand] = useState('');
  const [storeOptions, setStoreOptions] = useState([]);

  // Pricing & Inventory
  const [sku, setSku] = useState('');
  const [price, setPrice] = useState('');
  const [salePrice, setSalePrice] = useState('');
  const [costPerItem, setCostPerItem] = useState('');
  const [barcode, setBarcode] = useState('');
  const [storehouseManagement, setStorehouseManagement] = useState(false); // set from the product on edit
  const [quantity, setQuantity] = useState('');

  // Shipping
  const [weight, setWeight] = useState('');
  const [length, setLength] = useState('');
  const [width, setWidth] = useState('');
  const [height, setHeight] = useState('');

  // Quantity Limits
  const [minOrderQty, setMinOrderQty] = useState('0');
  const [maxOrderQty, setMaxOrderQty] = useState('0');

  // Specification Table (loaded from API — no hard-coded options)
  const [specTable, setSpecTable] = useState('');
  const [specTableOptions, setSpecTableOptions] = useState([]);

  // Tags
  const [tags, setTags] = useState([]);
  const [newTagInput, setNewTagInput] = useState('');

  // Collections, Labels, Taxes
  const NO_COLLECTIONS = { newArrival: false, bestSellers: false, specialOffer: false };
  const NO_LABELS = { hot: false, new: false, sale: false };
  const [collections, setCollections] = useState(NO_COLLECTIONS);
  const [labels, setLabels] = useState(NO_LABELS);

  const [seo, setSeo] = useState(() => normalizeSeoState({}));
  const [seoOpen, setSeoOpen] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [urlPromptOpen, setUrlPromptOpen] = useState(false);
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [descriptionHtml, setDescriptionHtml] = useState('');
  const [contentHtml, setContentHtml] = useState('');
  const [editorsReady, setEditorsReady] = useState(Boolean(isCreate));
  // Product Images Gallery
  const [images, setImages] = useState([]);
  const [featuredImage, setFeaturedImage] = useState('');
  const [video, setVideo] = useState('');
  // Which picker the media modals fill: the image gallery or the featured image.
  const [pickTarget, setPickTarget] = useState('images');

  // Category (single-select, backed by the real Category collection)
  const [categoryList, setCategoryList] = useState([]);
  const [categoryRef, setCategoryRef] = useState('');

  // Dynamic, category-driven attributes: assignments come from CategoryAttribute,
  // non-variant values are stored in `specValues`, variant-flagged attributes let
  // the admin pick multiple values in `variantValueSelections` to generate variants.
  const [categoryAttrs, setCategoryAttrs] = useState([]);
  const [categoryAttrsLoading, setCategoryAttrsLoading] = useState(false);
  const [specValues, setSpecValues] = useState({});
  const [variantValueSelections, setVariantValueSelections] = useState({});
  const [variants, setVariants] = useState([]);

  // FAQs
  const [faqs, setFaqs] = useState([]);

  // Toast / Save State
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    liveEcommerceList('specification-tables')
      .then((list) => setSpecTableOptions(Array.isArray(list) ? list : []))
      .catch(() => setSpecTableOptions([]));
    categoryService
      .getAllCategories()
      .then((res) => setCategoryList(Array.isArray(res?.data) ? res.data : []))
      .catch(() => setCategoryList([]));
    // Store names of active sellers (the old list had two made-up stores).
    api
      .get('/vendors/approved')
      .then((res) => {
        const names = (Array.isArray(res.data?.data) ? res.data.data : []).map((v) => v.storeName).filter(Boolean);
        setStoreOptions([...new Set(names)].sort((a, b) => a.localeCompare(b)));
      })
      .catch(() => setStoreOptions([]));
  }, []);

  // Whenever the selected category changes, load which specification attributes apply to it.
  useEffect(() => {
    if (!categoryRef) {
      setCategoryAttrs([]);
      return;
    }
    let cancelled = false;
    setCategoryAttrsLoading(true);
    fetchCategoryAttributes(categoryRef)
      .then((rows) => {
        if (!cancelled) setCategoryAttrs(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        if (!cancelled) setCategoryAttrs([]);
      })
      .finally(() => {
        if (!cancelled) setCategoryAttrsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [categoryRef]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (isCreate) {
        setEditorsReady(true);
        return;
      }
      setEditorsReady(false);
      try {
        let product = null;
        if (isMongoId(productId)) {
          try {
            product = await fetchProductById(productId);
          } catch {
            product = null;
          }
        }
        if (!product && !isMongoId(productId)) {
          // Old list links used legacy ids: find that exact product, never another one.
          try {
            const list = await fetchAdminProducts();
            product = list.find((p) => String(p.id) === String(productId) || String(p.legacyId) === String(productId)) || null;
          } catch {
            product = null;
          }
        }
        if (cancelled) return;
        if (!product) {
          setLoadError('This product could not be loaded. It may have been deleted, or the connection failed. Reload to try again.');
          setEditorsReady(true);
          return;
        }
        setMongoId(product._id || (isMongoId(product.id) ? product.id : null));
        setName(product.title || product.name || '');
        setPermalink(product.slug || product.seo?.general?.slug || slugify(product.name || ''));
        setStatus(product.lifecycle || (product.published ? 'Published' : 'Draft'));
        setStore(product.store || product.storeName || '');
        setIsFeatured(Boolean(product.isFeatured || product.bestseller));
        setBrand(product.brand || '');
        setSku(product.sku || '');
        setPrice(String(product.oldPrice || product.price || '').replace(/\B(?=(\d{3})+(?!\d))/g, ','));
        setSalePrice(String(product.salePrice || product.price || '').replace(/\B(?=(\d{3})+(?!\d))/g, ','));
        setCostPerItem(String(product.costPerItem || ''));
        setBarcode(product.barcode || '');
        setStorehouseManagement(product.trackQuantity !== false);
        setQuantity(String(product.stock ?? product.quantity ?? ''));
        setWeight(String(product.weight ?? ''));
        setLength(String(product.length ?? ''));
        setWidth(String(product.width ?? ''));
        setHeight(String(product.height ?? ''));
        setMinOrderQty(String(product.minQty ?? 0));
        setMaxOrderQty(String(product.maxQty ?? 0));
        setSpecTable(
          String(product.specificationTable?._id || product.specificationTable || '')
        );
        setCategoryRef(String(product.categoryRef?._id || product.categoryRef || ''));
        if (Array.isArray(product.specifications)) {
          const specMap = {};
          product.specifications.forEach((s) => {
            const attrId = String(s.attribute?._id || s.attribute || '');
            if (attrId) specMap[attrId] = s.value;
          });
          setSpecValues(specMap);
        }
        if (Array.isArray(product.variants) && product.variants.length) {
          setVariants(
            product.variants.map((v) => ({
              sku: v.sku || '',
              attributes: Array.isArray(v.attributes)
                ? v.attributes.map((a) => ({
                    attribute: String(a.attribute?._id || a.attribute || ''),
                    name: a.name || '',
                    value: a.value || '',
                  }))
                : [],
              price: v.price ?? '',
              oldPrice: v.oldPrice ?? '',
              salePrice: v.salePrice ?? '',
              stock: v.stock ?? '',
              weight: v.weight ?? '',
              barcode: v.barcode || '',
              images: Array.isArray(v.images) ? v.images : [],
              status: v.status || 'Published',
            }))
          );
        }
        if (Array.isArray(product.tagList) && product.tagList.length) setTags(product.tagList);
        else if (typeof product.tags === 'string' && product.tags) setTags(product.tags.split(',').map((t) => t.trim()).filter(Boolean));
        else setTags([]);
        setCollections({ ...NO_COLLECTIONS, ...(product.collections || {}) });
        setLabels({ ...NO_LABELS, ...(product.labels || {}) });
        const productImages = Array.isArray(product.images) && product.images.length ? product.images : product.image ? [product.image] : [];
        setImages(productImages);
        setFeaturedImage(product.image || productImages[0] || '');
        setVideo(product.video || '');
        setSeo(
          normalizeSeoState(product.seo, {
            slug: product.slug,
            seoTitle: product.seoTitle,
            seoDescription: product.seoDescription,
          })
        );
        // Exactly what is saved: short text stays short (it used to be swapped for template copy,
        // so edits looked lost after a reload).
        setDescriptionHtml(product.description ?? '');
        setContentHtml(product.content ?? '');
        setFaqs(parseFaqsFromProduct(product.faqs) || []);
        setLoaded(true);
        setEditorsReady(true);
      } catch {
        if (!cancelled) {
          setLoadError('This product could not be loaded. Reload to try again.');
          setEditorsReady(true);
        }
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [productId, isCreate]);

  const nonVariantAttrs = useMemo(
    () => categoryAttrs.filter((ca) => !ca.isVariantAttribute),
    [categoryAttrs]
  );
  const variantAttrs = useMemo(
    () => categoryAttrs.filter((ca) => ca.isVariantAttribute),
    [categoryAttrs]
  );

  const handleSave = async (andExit = false) => {
    // Never save an edit page that did not load (it would create a second product).
    if (!isCreate && (!loaded || !mongoId)) {
      setSaveError(loadError || 'The product has not loaded yet.');
      return;
    }
    setSaving(true);
    setSaveError('');
    try {
      const nextSlug = seo.general?.slug || permalink || slugify(name);
      const payload = {
        _id: mongoId,
        title: name,
        name,
        slug: nextSlug,
        sku,
        brand,
        store,
        storeName: store,
        category: categoryList.find((c) => String(c._id) === String(categoryRef))?.title || '',
        categoryRef: categoryRef || null,
        specifications: nonVariantAttrs
          .filter((ca) => specValues[String(ca.attribute?._id || ca.attribute)] !== undefined && specValues[String(ca.attribute?._id || ca.attribute)] !== '')
          .map((ca) => {
            const attrId = String(ca.attribute?._id || ca.attribute);
            return { attribute: attrId, name: ca.attribute?.name || '', value: specValues[attrId] };
          }),
        hasVariants: variants.length > 0,
        variants: variants.map((v) => ({
          sku: v.sku,
          attributes: v.attributes,
          price: parseMoney(v.price),
          oldPrice: parseMoney(v.oldPrice) || parseMoney(v.price),
          salePrice: parseMoney(v.salePrice) || parseMoney(v.price),
          stock: Number(v.stock) || 0,
          weight: parseMoney(v.weight),
          barcode: v.barcode,
          images: v.images,
          status: v.status,
        })),
        price: parseMoney(salePrice) || parseMoney(price),
        oldPrice: parseMoney(price),
        salePrice: parseMoney(salePrice) || parseMoney(price),
        costPerItem: parseMoney(costPerItem),
        barcode,
        stock: Number(quantity) || 0,
        trackQuantity: storehouseManagement,
        weight: parseMoney(weight),
        length: Number(length) || 0,
        width: Number(width) || 0,
        height: Number(height) || 0,
        minQty: Number(minOrderQty) || 0,
        maxQty: Number(maxOrderQty) || 0,
        specificationTable: specTable || null,
        isFeatured,
        lifecycle: status,
        images,
        image: featuredImage || images[0] || '',
        video,
        tagList: tags,
        tags: tags.join(', '),
        collections,
        labels,
        description: descriptionHtml,
        content: contentHtml,
        faqs: JSON.stringify(faqs.filter((f) => String(f.question || '').trim() || String(f.answer || '').trim())),
        seo: {
          ...seo,
          general: { ...seo.general, slug: nextSlug },
        },
        seoTitle: seo.general?.metaTitle || '',
        seoDescription: seo.general?.metaDescription || '',
      };
      const saved = await saveProduct(payload, 'admin');
      if (saved?._id) setMongoId(saved._id);
      setPermalink(nextSlug);
      setSaveSuccess(true);
      setTimeout(() => {
        setSaveSuccess(false);
        if (andExit) navigate('/admin/ecommerce/products');
      }, 900);
    } catch (err) {
      setSaveError(err?.parsedMessage || err?.message || 'Failed to save product');
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async () => {
    setDuplicating(true);
    setSaveError('');
    try {
      const copied = await duplicateProduct(mongoId);
      setDuplicateOpen(false);
      const newId = copied?._id || copied?.id;
      if (newId) {
        navigate(`/admin/ecommerce/products/edit/${newId}`);
      } else {
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 1200);
      }
    } catch (err) {
      setSaveError(err?.message || 'Duplicate failed');
      setDuplicateOpen(false);
    } finally {
      setDuplicating(false);
    }
  };

  const handleRemoveTag = (tagToRemove) => {
    setTags(tags.filter((t) => t !== tagToRemove));
  };

  const handleAddTag = (e) => {
    if (e.key === 'Enter' && newTagInput.trim()) {
      e.preventDefault();
      if (!tags.includes(newTagInput.trim())) {
        setTags([...tags, newTagInput.trim()]);
      }
      setNewTagInput('');
    }
  };

  const handleSpecValueChange = (attributeId, value) => {
    setSpecValues((prev) => ({ ...prev, [attributeId]: value }));
  };

  const handleVariantValueToggle = (attributeId, value) => {
    setVariantValueSelections((prev) => {
      const current = prev[attributeId] || [];
      const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
      return { ...prev, [attributeId]: next };
    });
  };

  const handleGenerateVariants = () => {
    const axes = variantAttrs
      .map((ca) => {
        const attrId = String(ca.attribute?._id || ca.attribute);
        return {
          attributeId: attrId,
          name: ca.attribute?.name || '',
          values: variantValueSelections[attrId] || [],
        };
      })
      .filter((axis) => axis.values.length);

    const combinations = generateVariantCombinations(axes);
    const baseSku = sku || slugify(name).toUpperCase().slice(0, 10) || 'VAR';
    setVariants(
      combinations.map((attrs) => {
        const existing = variants.find(
          (v) =>
            v.attributes.length === attrs.length &&
            v.attributes.every((a, i) => a.attribute === attrs[i].attribute && a.value === attrs[i].value)
        );
        if (existing) return existing;
        return {
          sku: `${baseSku}-${variantSkuSuffix(attrs)}`,
          attributes: attrs,
          price: price,
          oldPrice: price,
          salePrice: salePrice,
          stock: '',
          weight: '',
          barcode: '',
          images: [],
          status: 'Published',
        };
      })
    );
  };

  const handleVariantFieldChange = (index, field, value) => {
    setVariants((prev) => prev.map((v, i) => (i === index ? { ...v, [field]: value } : v)));
  };

  const handleRemoveVariant = (index) => {
    setVariants((prev) => prev.filter((_, i) => i !== index));
  };

  const handleRemoveFaq = (faqId) => {
    setFaqs(faqs.filter((f) => f.id !== faqId));
  };

  const handleAddFaq = () => {
    setFaqs([
      ...faqs,
      { id: Date.now(), question: '', answer: '' }
    ]);
  };

  return (
    <EcommerceLayout
      breadcrumb={[
        <Link key="1" to="/admin/ecommerce/products" className="hover:underline">
          PRODUCTS
        </Link>,
        isCreate
          ? `NEW PRODUCT${name ? ` - ${name.slice(0, 50)}` : ''}`
          : `EDIT PRODUCT${mongoId ? ` #${shortId(mongoId)}` : ''} - ${name.slice(0, 50)}${name.length > 50 ? '...' : ''}`
      ]}
    >
      {/* Toast Notification */}
      {saveSuccess && (
        <div className="fixed top-16 right-6 z-50 bg-emerald-600 text-white text-xs font-semibold px-4 py-2.5 rounded-md shadow-lg flex items-center gap-2 animate-bounce">
          <FiCheck size={16} />
          <span>Product saved successfully!</span>
        </div>
      )}

      <MediaUrlInsertModal
        open={urlPromptOpen}
        onClose={() => setUrlPromptOpen(false)}
        onInsertUrl={(url) => {
          setImages((prev) => (prev.includes(url) ? prev : [...prev, url]));
          if (pickTarget === 'featured' || !featuredImage) setFeaturedImage(url);
        }}
        onOpenGallery={() => setGalleryOpen(true)}
      />

      <MediaGalleryModal
        open={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        onInsert={(asset) => {
          if (!asset?.url) return;
          setImages((prev) => (prev.includes(asset.url) ? prev : [...prev, asset.url]));
          if (pickTarget === 'featured' || !featuredImage) setFeaturedImage(asset.url);
        }}
      />

      {duplicateOpen ? (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/45 p-4">
          <div className="bg-white rounded-md shadow-xl w-full max-w-sm p-6 text-center relative">
            <button
              type="button"
              onClick={() => setDuplicateOpen(false)}
              className="absolute top-3 right-3 text-slate-400 hover:text-slate-700"
            >
              ×
            </button>
            <div className="mx-auto w-10 h-10 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mb-3">
              <FiInfo size={20} />
            </div>
            <h3 className="text-sm font-bold text-slate-800 mb-1">Duplicate product</h3>
            <p className="text-xs text-slate-500 mb-5">Are you sure you want to duplicate this product?</p>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleDuplicate}
                disabled={duplicating}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md disabled:opacity-60"
              >
                {duplicating ? 'Duplicating…' : 'Duplicate'}
              </button>
              <button
                type="button"
                onClick={() => setDuplicateOpen(false)}
                className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-md hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {loadError ? (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-md p-3 mb-5 text-xs">{loadError}</div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* ========================================================================= */}
        {/* LEFT MAIN COLUMN (8 cols)                                                */}
        {/* ========================================================================= */}
        <div className="lg:col-span-8 space-y-5">
          {/* Card: Name & Permalink */}
          <div className="bg-white p-4 sm:p-5 rounded-md border border-slate-200 shadow-2xs space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Name<span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full border border-slate-300 rounded-md py-2 px-3 text-xs text-slate-800 focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500 font-medium"
                placeholder="Enter product title..."
              />
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between text-xs mb-1 text-slate-600">
                <span className="font-semibold text-slate-700">
                  Permalink <span className="text-red-500">*</span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setPermalink(
                      name
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/(^-|-$)+/g, '')
                    )
                  }
                  className="text-blue-600 hover:underline flex items-center gap-1 font-medium"
                >
                  <FiRotateCcw size={11} />
                  <span>Generate URL</span>
                </button>
              </div>

              <div className="flex items-center rounded-md border border-slate-300 bg-slate-50 overflow-hidden text-xs">
                <span className="px-2.5 py-1.5 text-slate-500 bg-slate-100 border-r border-slate-300 select-none text-[11px]">
                  {productPublicBase()}
                </span>
                <input
                  type="text"
                  value={permalink}
                  onChange={(e) => setPermalink(e.target.value)}
                  className="flex-1 bg-white py-1.5 px-2.5 text-xs text-slate-800 focus:outline-hidden"
                />
              </div>

              <div className="mt-1.5 text-[11px] text-slate-500 flex items-center gap-1">
                <span>Preview:</span>
                <a
                  href={productPublicUrl(permalink || mongoId || productId)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-600 hover:underline break-all"
                >
                  {productPublicUrl(permalink || mongoId || productId)}
                </a>
              </div>
            </div>

            {/* Description Editor */}
            {!editorsReady ? (
              <div className="text-xs text-slate-500 py-6 border border-dashed border-slate-200 rounded-md text-center">
                Loading description &amp; content…
              </div>
            ) : (
              <>
                <AdminCkEditor
                  label="Description"
                  value={descriptionHtml}
                  onChange={setDescriptionHtml}
                  minHeight={120}
                  placeholder="Short product description…"
                  editorKey={`desc-${productId}`}
                  defaultVisible
                />

                <AdminCkEditor
                  label="Content"
                  value={contentHtml}
                  onChange={setContentHtml}
                  minHeight={280}
                  showUiBlocksHint
                  placeholder="Full product content…"
                  editorKey={`content-${productId}`}
                  defaultVisible
                />
              </>
            )}
          </div>

          {/* Card: Images Gallery */}
          <div className="bg-white p-4 sm:p-5 rounded-md border border-slate-200 shadow-2xs">
            <h4 className="text-xs font-bold text-slate-800 mb-3 uppercase tracking-wider">Images</h4>
            <div className="flex flex-wrap gap-3 items-center">
              {images.map((imgSrc, idx) => (
                <div
                  key={idx}
                  className="relative group w-24 h-24 rounded-md border border-slate-200 overflow-hidden bg-slate-50 flex items-center justify-center"
                >
                  <img src={imgSrc} alt="Preview" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setImages(images.filter((_, i) => i !== idx))}
                    className="absolute top-1 right-1 bg-red-600 text-white p-1 rounded-full opacity-90 group-hover:opacity-100 transition shadow-xs hover:scale-110"
                    title="Remove image"
                  >
                    <FiTrash2 size={11} />
                  </button>
                </div>
              ))}

              <button
                type="button"
                onClick={() => { setPickTarget('images'); setUrlPromptOpen(true); }}
                className="w-24 h-24 border-2 border-dashed border-slate-300 rounded-md flex flex-col items-center justify-center text-slate-500 hover:text-blue-600 hover:border-blue-400 transition bg-slate-50/50"
              >
                <FiPlus size={20} />
                <span className="text-[11px] font-medium mt-1">Add Images</span>
              </button>
            </div>

          </div>

          {/* Card: Product video (seller uploads or a YouTube link; saved in product.video) */}
          <ProductVideoField value={video} onChange={setVideo} />

          {/* Card: Specification Tables */}
          <div className="bg-white p-4 sm:p-5 rounded-md border border-slate-200 shadow-2xs">
            <h4 className="text-xs font-bold text-slate-800 mb-2 uppercase tracking-wider">Specification Tables</h4>
            <select
              value={specTable}
              onChange={(e) => setSpecTable(e.target.value)}
              className="w-full border border-slate-300 rounded-md py-1.5 px-3 text-xs text-slate-700 bg-white focus:outline-hidden focus:border-blue-500"
            >
              <option value="">None</option>
              {specTableOptions.map((t) => (
                <option key={t._id || t.id} value={t._id || t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500 mt-1.5">
              Select the specification table to display in this product
            </p>
          </div>

          {/* Card: Overview (Price, Inventory, Shipping) */}
          <div className="bg-white p-4 sm:p-5 rounded-md border border-slate-200 shadow-2xs space-y-4">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider pb-2 border-b border-slate-100">
              Overview
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">SKU</label>
                <input
                  type="text"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  className="w-full border border-slate-300 rounded-md py-1.5 px-3 text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Price ₹</label>
                <input
                  type="text"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className="w-full border border-slate-300 rounded-md py-1.5 px-3 text-xs font-medium"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">Price sale ₹</label>
                  <a href="#discount-period" className="text-[11px] text-blue-600 hover:underline">
                    Choose Discount Period
                  </a>
                </div>
                <input
                  type="text"
                  value={salePrice}
                  onChange={(e) => setSalePrice(e.target.value)}
                  className="w-full border border-slate-300 rounded-md py-1.5 px-3 text-xs font-medium"
                />
                <div className="mt-1 text-[11px] text-slate-500">
                  Discount <strong className="text-emerald-600 font-bold">32%</strong> from original price.
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Cost per item ₹</label>
                <input
                  type="text"
                  value={costPerItem}
                  onChange={(e) => setCostPerItem(e.target.value)}
                  className="w-full border border-slate-300 rounded-md py-1.5 px-3 text-xs font-medium"
                />
                <p className="text-[10px] text-slate-400 mt-1">Customers won't see this price.</p>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Barcode (ISBN, UPC, GTIN, etc.)
                </label>
                <input
                  type="text"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="e.g. 890123456789"
                  className="w-full border border-slate-300 rounded-md py-1.5 px-3 text-xs"
                />
              </div>
            </div>

            {/* Storehouse Management */}
            <div className="pt-3 border-t border-slate-100">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={storehouseManagement}
                  onChange={(e) => setStorehouseManagement(e.target.checked)}
                  className="rounded-sm border-slate-300 text-blue-600 focus:ring-blue-500 h-4 w-4"
                />
                <span className="text-xs font-semibold text-slate-700">With storehouse management</span>
              </label>

              {storehouseManagement && (
                <div className="mt-3 pl-6 space-y-3">
                  <div className="max-w-xs">
                    <label className="block text-xs font-medium text-slate-600 mb-1">Quantity</label>
                    <input
                      type="number"
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      className="w-full border border-slate-300 rounded-md py-1.5 px-3 text-xs"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Shipping Box */}
            <div className="pt-3 border-t border-slate-100">
              <h5 className="text-xs font-bold text-slate-700 mb-2.5">Shipping</h5>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Weight (g)</label>
                  <input
                    type="text"
                    value={weight}
                    onChange={(e) => setWeight(e.target.value)}
                    className="w-full border border-slate-300 rounded-md py-1 px-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Length (cm)</label>
                  <input
                    type="text"
                    value={length}
                    onChange={(e) => setLength(e.target.value)}
                    className="w-full border border-slate-300 rounded-md py-1 px-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Wide (cm)</label>
                  <input
                    type="text"
                    value={width}
                    onChange={(e) => setWidth(e.target.value)}
                    className="w-full border border-slate-300 rounded-md py-1 px-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Height (cm)</label>
                  <input
                    type="text"
                    value={height}
                    onChange={(e) => setHeight(e.target.value)}
                    className="w-full border border-slate-300 rounded-md py-1 px-2.5 text-xs"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Card: Specifications (dynamic, category-driven, non-variant attributes) */}
          <div className="bg-white p-4 sm:p-5 rounded-md border border-slate-200 shadow-2xs space-y-3">
            <div className="flex items-center justify-between mb-1">
              <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Specifications</h4>
              {categoryRef ? (
                <Link
                  to="/admin/ecommerce/categories"
                  className="text-xs text-blue-600 hover:text-blue-700 font-semibold"
                >
                  Manage category attributes
                </Link>
              ) : null}
            </div>
            {!categoryRef ? (
              <p className="text-[11px] text-slate-500">
                Select a category above to load the attributes that apply to this product.
              </p>
            ) : categoryAttrsLoading ? (
              <p className="text-[11px] text-slate-500">Loading attributes for this category…</p>
            ) : nonVariantAttrs.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                No non-variant attributes assigned to this category yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {nonVariantAttrs.map((ca) => {
                  const attr = ca.attribute || {};
                  const attrId = String(attr._id || ca.attribute);
                  const value = specValues[attrId] ?? '';
                  return (
                    <div key={attrId} className={attr.type === 'Textarea' ? 'sm:col-span-2' : ''}>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {attr.name}
                        {ca.isRequired ? <span className="text-red-500"> *</span> : null}
                        {attr.unit ? <span className="text-slate-400 font-normal"> ({attr.unit})</span> : null}
                      </label>
                      {attr.type === 'Textarea' ? (
                        <textarea
                          rows={2}
                          value={value}
                          onChange={(e) => handleSpecValueChange(attrId, e.target.value)}
                          className="w-full border border-slate-300 rounded-md py-1.5 px-3 text-xs"
                        />
                      ) : attr.type === 'Select' ? (
                        <select
                          value={value}
                          onChange={(e) => handleSpecValueChange(attrId, e.target.value)}
                          className="w-full border border-slate-300 rounded-md py-1.5 px-3 text-xs bg-white"
                        >
                          <option value="">Select…</option>
                          {(attr.options || []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : attr.type === 'Radio' ? (
                        <div className="flex flex-wrap gap-3 pt-1">
                          {(attr.options || []).map((opt) => (
                            <label key={opt} className="flex items-center gap-1 text-xs cursor-pointer">
                              <input
                                type="radio"
                                name={`spec-${attrId}`}
                                checked={value === opt}
                                onChange={() => handleSpecValueChange(attrId, opt)}
                                className="text-blue-600"
                              />
                              {opt}
                            </label>
                          ))}
                        </div>
                      ) : attr.type === 'Checkbox' ? (
                        <div className="flex flex-wrap gap-3 pt-1">
                          {(attr.options || []).map((opt) => {
                            const arr = Array.isArray(value) ? value : [];
                            return (
                              <label key={opt} className="flex items-center gap-1 text-xs cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={arr.includes(opt)}
                                  onChange={() =>
                                    handleSpecValueChange(
                                      attrId,
                                      arr.includes(opt) ? arr.filter((v) => v !== opt) : [...arr, opt]
                                    )
                                  }
                                  className="rounded-sm border-slate-300 text-blue-600 h-3.5 w-3.5"
                                />
                                {opt}
                              </label>
                            );
                          })}
                        </div>
                      ) : (
                        <input
                          type="text"
                          value={value}
                          onChange={(e) => handleSpecValueChange(attrId, e.target.value)}
                          placeholder={attr.defaultValue || ''}
                          className="w-full border border-slate-300 rounded-md py-1.5 px-3 text-xs"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Card: Variants (generated from variant-flagged category attributes) */}
          {categoryRef && (variantAttrs.length > 0 || variants.length > 0) ? (
            <div className="bg-white p-4 sm:p-5 rounded-md border border-slate-200 shadow-2xs space-y-3">
              <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Variants</h4>

              {variantAttrs.length > 0 ? (
                <div className="space-y-3 border border-slate-200 rounded-md p-3 bg-slate-50/60">
                  {variantAttrs.map((ca) => {
                    const attr = ca.attribute || {};
                    const attrId = String(attr._id || ca.attribute);
                    const selected = variantValueSelections[attrId] || [];
                    return (
                      <div key={attrId}>
                        <div className="text-xs font-semibold text-slate-700 mb-1">{attr.name}</div>
                        <div className="flex flex-wrap gap-2">
                          {(attr.options || []).map((opt) => (
                            <button
                              type="button"
                              key={opt}
                              onClick={() => handleVariantValueToggle(attrId, opt)}
                              className={`text-[11px] px-2.5 py-1 rounded-full border transition ${
                                selected.includes(opt)
                                  ? 'bg-blue-600 border-blue-600 text-white'
                                  : 'bg-white border-slate-300 text-slate-600 hover:border-blue-400'
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                          {!(attr.options || []).length ? (
                            <span className="text-[11px] text-slate-400">
                              No values defined for this attribute yet.
                            </span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                  <button
                    type="button"
                    onClick={handleGenerateVariants}
                    className="text-xs bg-slate-800 hover:bg-slate-900 text-white font-semibold px-3 py-1.5 rounded-md"
                  >
                    Generate variants
                  </button>
                </div>
              ) : null}

              {variants.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] border border-slate-200 rounded-md overflow-hidden">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="text-left px-2 py-1.5 font-semibold">Combination</th>
                        <th className="text-left px-2 py-1.5 font-semibold">SKU</th>
                        <th className="text-left px-2 py-1.5 font-semibold">Price ₹</th>
                        <th className="text-left px-2 py-1.5 font-semibold">Sale ₹</th>
                        <th className="text-left px-2 py-1.5 font-semibold">Stock</th>
                        <th className="text-left px-2 py-1.5 font-semibold">Status</th>
                        <th className="px-2 py-1.5"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {variants.map((v, index) => (
                        <tr key={index} className="border-t border-slate-100">
                          <td className="px-2 py-1.5 text-slate-700">
                            {v.attributes.map((a) => a.value).join(' / ') || '—'}
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={v.sku}
                              onChange={(e) => handleVariantFieldChange(index, 'sku', e.target.value)}
                              className="w-28 border border-slate-300 rounded-sm py-1 px-1.5 font-mono"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={v.price}
                              onChange={(e) => handleVariantFieldChange(index, 'price', e.target.value)}
                              className="w-20 border border-slate-300 rounded-sm py-1 px-1.5"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={v.salePrice}
                              onChange={(e) => handleVariantFieldChange(index, 'salePrice', e.target.value)}
                              className="w-20 border border-slate-300 rounded-sm py-1 px-1.5"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={v.stock}
                              onChange={(e) => handleVariantFieldChange(index, 'stock', e.target.value)}
                              className="w-16 border border-slate-300 rounded-sm py-1 px-1.5"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <select
                              value={v.status}
                              onChange={(e) => handleVariantFieldChange(index, 'status', e.target.value)}
                              className="border border-slate-300 rounded-sm py-1 px-1 bg-white"
                            >
                              <option value="Published">Published</option>
                              <option value="Draft">Draft</option>
                            </select>
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveVariant(index)}
                              className="text-slate-400 hover:text-red-600"
                              title="Remove variant"
                            >
                              <FiTrash2 size={12} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Card: Product Options */}
          <div className="bg-white p-4 sm:p-5 rounded-md border border-slate-200 shadow-2xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Product options</h4>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="text-xs text-blue-600 hover:text-blue-700 font-semibold border border-blue-200 hover:bg-blue-50 px-2.5 py-1 rounded-md transition"
                >
                  Add new option
                </button>
                <select className="border border-slate-300 text-xs rounded-md py-1 px-2 text-slate-700">
                  <option>Select Global Option</option>
                  <option>Metal</option>
                  <option>RAM</option>
                  <option>CPU</option>
                  <option>HDD</option>
                </select>
                <button
                  type="button"
                  className="text-xs bg-slate-700 text-white font-medium px-2.5 py-1 rounded-md hover:bg-slate-800 transition"
                >
                  Add Global Option
                </button>
              </div>
            </div>
          </div>

          {/* Card: Related & Cross-selling Products */}
          <div className="bg-white p-4 sm:p-5 rounded-md border border-slate-200 shadow-2xs space-y-4">
            <div>
              <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-2">Related products</h4>
              <div className="relative">
                <input
                  type="text"
                  placeholder="Search products..."
                  className="w-full border border-slate-300 rounded-md py-1.5 pl-8 pr-3 text-xs"
                />
                <FiSearch className="absolute left-2.5 top-2 text-slate-400" size={14} />
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-2">
                Cross-selling products
              </h4>
              <div className="relative">
                <input
                  type="text"
                  placeholder="Search products..."
                  className="w-full border border-slate-300 rounded-md py-1.5 pl-8 pr-3 text-xs"
                />
                <FiSearch className="absolute left-2.5 top-2 text-slate-400" size={14} />
              </div>
              <div className="text-[11px] text-slate-500 mt-2 space-y-1">
                <p>
                  <strong>* Price field:</strong> Enter the amount you want to reduce from the original price.
                </p>
                <p>
                  <strong>* Type field:</strong> Choose discount type: Fixed (reduce a specific amount) or Percent.
                </p>
              </div>
            </div>
          </div>

          {/* Card: Product FAQs */}
          <div className="bg-white p-4 sm:p-5 rounded-md border border-slate-200 shadow-2xs space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Product FAQs</h4>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddFaq}
                  className="text-xs text-blue-600 hover:text-blue-700 font-semibold border border-blue-200 hover:bg-blue-50 px-2.5 py-1 rounded-md transition flex items-center gap-1"
                >
                  <FiPlus size={13} />
                  <span>Add new</span>
                </button>
                <span className="text-xs text-slate-400">or</span>
                <button
                  type="button"
                  className="text-xs text-blue-600 hover:underline font-medium"
                >
                  Select from existing FAQs
                </button>
              </div>
            </div>

            <div className="space-y-3 pt-1">
              {faqs.map((faq, index) => (
                <div
                  key={faq.id}
                  className="border border-slate-200 rounded-md p-3 bg-slate-50/50 space-y-2 relative"
                >
                  <button
                    type="button"
                    onClick={() => handleRemoveFaq(faq.id)}
                    className="absolute top-2.5 right-2.5 text-slate-400 hover:text-red-600 p-1 transition"
                    title="Remove question"
                  >
                    <FiTrash2 size={13} />
                  </button>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Question #{index + 1}
                    </label>
                    <input
                      type="text"
                      value={faq.question}
                      onChange={(e) => {
                        const updated = [...faqs];
                        updated[index].question = e.target.value;
                        setFaqs(updated);
                      }}
                      className="w-full bg-white border border-slate-300 rounded-md py-1.5 px-2.5 text-xs text-slate-800 focus:outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Answer</label>
                    <textarea
                      rows={3}
                      value={faq.answer}
                      onChange={(e) => {
                        const updated = [...faqs];
                        updated[index].answer = e.target.value;
                        setFaqs(updated);
                      }}
                      className="w-full bg-white border border-slate-300 rounded-md py-1.5 px-2.5 text-xs text-slate-800 focus:outline-hidden"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Card: Search Engine Optimize (SEO) */}
          <div className="bg-white p-4 sm:p-5 rounded-md border border-slate-200 shadow-2xs space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2 gap-2">
              <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Search Engine Optimize</h4>
              <div className="flex items-center gap-2 shrink-0">
                {seoOpen ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const metaTitle = name ? `${name} | Jaipurio`.slice(0, 60) : '';
                        const metaDescription = String(descriptionHtml || '')
                          .replace(/<[^>]+>/g, ' ')
                          .replace(/\s+/g, ' ')
                          .trim()
                          .slice(0, 160);
                        const slug = permalink || slugify(name);
                        setSeo(
                          normalizeSeoState({
                            general: {
                              slug,
                              metaTitle,
                              metaDescription,
                              metaKeywords: '',
                              robots: 'index,follow',
                              canonicalUrl: '',
                            },
                            social: {
                              ogTitle: metaTitle,
                              ogDescription: metaDescription,
                              ogImage: featuredImage || images[0] || '',
                              twitterTitle: metaTitle,
                              twitterDescription: metaDescription,
                              twitterImage: featuredImage || images[0] || '',
                            },
                            advanced: {
                              schemaMarkup: '',
                              customHead: '',
                              noIndex: false,
                              noFollow: false,
                            },
                          })
                        );
                      }}
                      className="text-xs text-white bg-blue-600 hover:bg-blue-700 font-semibold px-2.5 py-1 rounded-sm"
                    >
                      Create
                    </button>
                    <button
                      type="button"
                      onClick={() => setSeoOpen(false)}
                      className="text-xs text-blue-600 hover:underline font-semibold"
                    >
                      Hide SEO meta
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      // Prefer latest saved SEO from API when editing existing product
                      if (mongoId && isMongoId(mongoId)) {
                        try {
                          const product = await fetchProductById(mongoId);
                          if (product?.seo) {
                            setSeo(
                              normalizeSeoState(product.seo, {
                                slug: product.slug || permalink,
                                seoTitle: product.seoTitle,
                                seoDescription: product.seoDescription,
                              })
                            );
                          }
                        } catch {
                          /* keep in-memory seo */
                        }
                      }
                      setSeoOpen(true);
                    }}
                    className="text-xs text-blue-600 hover:underline font-semibold"
                  >
                    Edit
                  </button>
                )}
              </div>
            </div>

            {seoOpen && (
              <SeoEditorPanel
                value={seo}
                onChange={setSeo}
                previewTitle={name}
                previewUrl={productPublicUrl(seo.general?.slug || permalink || mongoId || productId)}
                onGenerateSlug={() => {
                  const s = slugify(name);
                  setPermalink(s);
                  setSeo((prev) => ({
                    ...prev,
                    general: { ...prev.general, slug: s },
                  }));
                }}
              />
            )}
            {saveError ? (
              <div className="text-xs text-red-600 font-medium">{saveError}</div>
            ) : null}
          </div>
        </div>

        {/* ========================================================================= */}
        {/* RIGHT SIDEBAR COLUMN (4 cols)                                             */}
        {/* ========================================================================= */}
        <div className="lg:col-span-4 space-y-4">
          {/* Card: Publish Actions */}
          <div className="bg-white p-4 rounded-md border border-slate-200 shadow-2xs space-y-2.5">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider border-b border-slate-100 pb-2">
              Publish
            </h4>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => handleSave(false)}
                disabled={saving}
                className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2 px-3 rounded-md text-xs shadow-xs transition disabled:opacity-60"
              >
                <FiSave size={14} />
                <span>{saving ? 'Saving…' : 'Save'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleSave(true)}
                disabled={saving}
                className="w-full flex items-center justify-center gap-2 bg-[#1E293B] hover:bg-slate-900 text-white font-semibold py-2 px-3 rounded-md text-xs transition disabled:opacity-60"
              >
                <FiCheck size={14} />
                <span>Save & Exit</span>
              </button>

              <button
                type="button"
                onClick={() => setDuplicateOpen(true)}
                disabled={!mongoId || duplicating}
                className="w-full flex items-center justify-center gap-2 border border-slate-300 hover:bg-slate-50 text-slate-700 font-medium py-1.5 px-3 rounded-md text-xs transition disabled:opacity-50"
              >
                <FiCopy size={13} />
                <span>{duplicating ? 'Duplicating…' : 'Duplicate'}</span>
              </button>
            </div>
          </div>

          {/* Card: Status */}
          <div className="bg-white p-4 rounded-md border border-slate-200 shadow-2xs space-y-2">
            <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider">
              Status<span className="text-red-500">*</span>
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full border border-slate-300 rounded-md py-1.5 px-3 text-xs bg-white text-slate-700 focus:outline-hidden focus:border-blue-500"
            >
              <option value="Published">Published</option>
              <option value="Draft">Draft</option>
              <option value="Pending Approval">Pending Approval</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>

          {/* Card: Store */}
          <div className="bg-white p-4 rounded-md border border-slate-200 shadow-2xs space-y-2">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Store</h4>
            <select
              value={store}
              onChange={(e) => setStore(e.target.value)}
              className="w-full border border-slate-300 rounded-md py-1.5 px-3 text-xs bg-white text-slate-700 focus:outline-hidden"
            >
              <option value="">No store (Jaipurio's own product)</option>
              {[...new Set([store, ...storeOptions].filter(Boolean))].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          {/* Card: Is Featured */}
          <div className="bg-white p-4 rounded-md border border-slate-200 shadow-2xs">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isFeatured}
                onChange={(e) => setIsFeatured(e.target.checked)}
                className="rounded-sm border-slate-300 text-blue-600 focus:ring-blue-500 h-4 w-4"
              />
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">Is featured?</span>
            </label>
          </div>

          {/* Card: Category (single-select, from the real Category collection) */}
          <div className="bg-white p-4 rounded-md border border-slate-200 shadow-2xs space-y-2">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider border-b border-slate-100 pb-2">
              Category
            </h4>
            <select
              value={categoryRef}
              onChange={(e) => setCategoryRef(e.target.value)}
              className="w-full border border-slate-300 rounded-md py-1.5 px-3 text-xs bg-white text-slate-700 focus:outline-hidden focus:border-blue-500"
            >
              <option value="">Select a category…</option>
              {categoryList.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.path || c.title}
                </option>
              ))}
            </select>
            {!categoryList.length ? (
              <p className="text-[11px] text-amber-600">
                No categories yet —{' '}
                <Link to="/admin/ecommerce/categories" className="underline">
                  create one first
                </Link>
                .
              </p>
            ) : !categoryRef ? (
              <p className="text-[11px] text-slate-400">Selecting a category loads its dynamic attributes below.</p>
            ) : null}
          </div>

          {/* Card: Brand */}
          <div className="bg-white p-4 rounded-md border border-slate-200 shadow-2xs space-y-2">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Brand</h4>
            <input
              type="text"
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              placeholder="e.g. Jaipurio"
              className="w-full border border-slate-300 rounded-md py-1.5 px-3 text-xs focus:outline-hidden focus:border-blue-500"
            />
          </div>

          {/* Card: Featured Image */}
          <div className="bg-white p-4 rounded-md border border-slate-200 shadow-2xs space-y-2">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider border-b border-slate-100 pb-2">
              Featured image (optional)
            </h4>
            {featuredImage ? (
              <div className="relative group w-full h-44 rounded-md border border-slate-200 overflow-hidden bg-slate-100 flex items-center justify-center">
                <img src={featuredImage} alt="Featured" className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() => setFeaturedImage('')}
                  className="absolute top-2 right-2 bg-red-600 text-white p-1.5 rounded-full opacity-90 group-hover:opacity-100 transition shadow-xs"
                  title="Remove image"
                >
                  <FiTrash2 size={13} />
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-slate-400">No featured image: the first product image is used.</p>
            )}
            {images.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {images.map((src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setFeaturedImage(src)}
                    title="Use as featured image"
                    className={`w-10 h-10 rounded border overflow-hidden ${src === featuredImage ? 'border-blue-500 ring-2 ring-blue-200' : 'border-slate-200'}`}
                  >
                    <img src={src} alt="" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
            <div className="flex items-center justify-between text-xs text-blue-600 pt-1">
              <button type="button" onClick={() => { setPickTarget('featured'); setGalleryOpen(true); }} className="hover:underline font-medium">
                Choose image
              </button>
              <span className="text-slate-400">or</span>
              <button type="button" onClick={() => { setPickTarget('featured'); setUrlPromptOpen(true); }} className="hover:underline font-medium">
                Add from URL
              </button>
            </div>
          </div>

          {/* Card: Product Collections */}
          <div className="bg-white p-4 rounded-md border border-slate-200 shadow-2xs space-y-2">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider border-b border-slate-100 pb-2">
              Product collections
            </h4>
            <div className="space-y-1.5 text-xs text-slate-700">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={collections.newArrival}
                  onChange={(e) => setCollections({ ...collections, newArrival: e.target.checked })}
                  className="rounded-sm border-slate-300 text-blue-600 h-3.5 w-3.5"
                />
                <span>New Arrival</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={collections.bestSellers}
                  onChange={(e) => setCollections({ ...collections, bestSellers: e.target.checked })}
                  className="rounded-sm border-slate-300 text-blue-600 h-3.5 w-3.5"
                />
                <span>Best Sellers</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={collections.specialOffer}
                  onChange={(e) => setCollections({ ...collections, specialOffer: e.target.checked })}
                  className="rounded-sm border-slate-300 text-blue-600 h-3.5 w-3.5"
                />
                <span>Special Offer</span>
              </label>
            </div>
          </div>

          {/* Card: Labels */}
          <div className="bg-white p-4 rounded-md border border-slate-200 shadow-2xs space-y-2">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider border-b border-slate-100 pb-2">
              Labels
            </h4>
            <div className="space-y-1.5 text-xs text-slate-700">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={labels.hot}
                  onChange={(e) => setLabels({ ...labels, hot: e.target.checked })}
                  className="rounded-sm border-slate-300 text-blue-600 h-3.5 w-3.5"
                />
                <span>Hot</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={labels.new}
                  onChange={(e) => setLabels({ ...labels, new: e.target.checked })}
                  className="rounded-sm border-slate-300 text-blue-600 h-3.5 w-3.5"
                />
                <span>New</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={labels.sale}
                  onChange={(e) => setLabels({ ...labels, sale: e.target.checked })}
                  className="rounded-sm border-slate-300 text-blue-600 h-3.5 w-3.5"
                />
                <span>Sale</span>
              </label>
            </div>
          </div>

          {/* Card: Min & Max Order Quantity */}
          <div className="bg-white p-4 rounded-md border border-slate-200 shadow-2xs space-y-3">
            <div>
              <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-1">
                Minimum order quantity
              </h4>
              <input
                type="number"
                value={minOrderQty}
                onChange={(e) => setMinOrderQty(e.target.value)}
                className="w-full border border-slate-300 rounded-md py-1 px-2.5 text-xs"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                Minimum quantity to place an order, if the value is 0, there is no limit.
              </p>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-1">
                Maximum order quantity
              </h4>
              <input
                type="number"
                value={maxOrderQty}
                onChange={(e) => setMaxOrderQty(e.target.value)}
                className="w-full border border-slate-300 rounded-md py-1 px-2.5 text-xs"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                Maximum quantity to place an order, if the value is 0, there is no limit.
              </p>
            </div>
          </div>

          {/* Card: Tags */}
          <div className="bg-white p-4 rounded-md border border-slate-200 shadow-2xs space-y-2.5">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider border-b border-slate-100 pb-2">
              Tags
            </h4>
            <div className="flex flex-wrap gap-1.5">
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 text-slate-700 text-xs rounded-md border border-slate-200"
                >
                  <span>{tag}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveTag(tag)}
                    className="text-slate-400 hover:text-red-500 font-bold ml-0.5 text-sm"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <input
              type="text"
              value={newTagInput}
              onChange={(e) => setNewTagInput(e.target.value)}
              onKeyDown={handleAddTag}
              placeholder="Write some tags..."
              className="w-full border border-slate-300 rounded-md py-1.5 px-3 text-xs focus:outline-hidden focus:border-blue-500"
            />
          </div>
        </div>
      </div>
    </EcommerceLayout>
  );
};

export default AdminEcommerceProductEdit;
