import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import ProductCard from './ProductCard';
import { SlidersHorizontal, ChevronLeft, ChevronRight } from 'lucide-react';
import api from '../../utils/api';
import { useCategoryTree } from '../../utils/useCategoryTree';
import { mapApiProductToStorefront, sanitizeProductHtml } from '../../utils/storefrontProduct';
import { usePageSeo } from '../../utils/seo';
import { useShop } from '../../context/ShopContext';

const SORT_MAP = {
  popular: 'popular',
  rating: 'rating',
  'price-low': 'price-low',
  'price-high': 'price-high',
  discount: 'discount',
  new: 'new',
};

// 24 cards a page (was 100 full records, 1.7 MB): the grid loads fast and pages below.
const PAGE_SIZE = 24;

// categoryOverride: set by /product-categories/<slug>, which renders the shop for
// that category directly (a real, indexable URL) instead of redirecting.
const Shop = ({ categoryOverride = '' }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { categories } = useCategoryTree();
  const categoryParam = searchParams.get('category') || categoryOverride || '';
  const searchParam = searchParams.get('search') || '';
  // ?offers=1 (from "Today's Offers"): only discounted products, biggest discount first.
  const offersOnly = searchParams.get('offers') === '1';
  const maxPrice = Number(searchParams.get('maxPrice')) || 0;
  // ?brand=<slug> (old jaipurio.in /brands/<slug> links)
  const brandParam = (searchParams.get('brand') || '').toLowerCase();
  const [brandName, setBrandName] = useState('');
  const sortParam = searchParams.get('sort') || (offersOnly ? 'discount' : 'popular');
  const pageParam = Math.max(1, parseInt(searchParams.get('page'), 10) || 1);

  const selectedCategory = categoryParam === 'More' ? '' : categoryParam;

  // Each category gets its own title/description/canonical; search and filtered
  // views (offers, price, sort, page>1 of a search) are noindex.
  const categorySlug = selectedCategory ? categories.find((c) => c.name === selectedCategory)?.slug || '' : '';
  const seoSubject = selectedCategory || brandName || '';
  usePageSeo({
    title: seoSubject
      ? `Buy Handcrafted ${seoSubject} Online`
      : offersOnly
        ? "Today's Offers on Handcrafted Products"
        : 'Shop Handcrafted Rajasthani Products Online',
    description: seoSubject
      ? `Shop authentic handcrafted ${seoSubject.toLowerCase()} from Jaipur artisans on Jaipurio. Genuine products, secure payments and pan-India delivery.`
      : 'Browse the full Jaipurio catalogue: marble idols, terracotta and mitti pottery, home decor, jewellery and gifts handcrafted by Rajasthani artisans.',
    path: selectedCategory
      ? categorySlug
        ? `/product-categories/${categorySlug}`
        : `/shop?category=${encodeURIComponent(selectedCategory)}`
      : brandParam
        ? `/shop?brand=${encodeURIComponent(brandParam)}`
        : '/shop',
    noindex: Boolean(searchParam || offersOnly || maxPrice || searchParams.get('sort')),
  });

  const [products, setProducts] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Real category tree — only categories that actually have a live product,
  // fetched from the database so a chip never filters to an empty result.
  // Row 1 shows the top-level categories; once one is picked, row 2 drills
  // into its sub-categories (or its siblings when it is already a leaf).
  // Exact name first; an old/partial name (e.g. "Idols" from a banner link)
  // resolves to the broadest category containing it, like the API does.
  const selectedNode =
    categories.find((c) => c.name === selectedCategory) ||
    (selectedCategory
      ? [...categories]
          .filter((c) => c.name.toLowerCase().includes(selectedCategory.toLowerCase()))
          .sort((a, b) => a.level - b.level)[0]
      : undefined);
  const topLevel = categories.filter((c) => !c.parent);
  // Shown only on the plain category page (no search, brand, offer or price filter).
  const categoryDescription =
    selectedNode?.description && !searchParam && !brandParam && !offersOnly && !maxPrice && pageParam === 1
      ? sanitizeProductHtml(
          String(selectedNode.description)
            .replace(/<script[\s\S]*?<\/script>/gi, '')
            .replace(/\son\w+="[^"]*"/gi, '')
            .replace(/href="https?:\/\/(www\.)?jaipurio\.in\/*/gi, 'href="/')
        )
      : '';
  // Home / Shop / Home & Living / … / current — every level is a link
  const trail = (() => {
    const chain = [];
    for (let node = selectedNode; node; node = categories.find((c) => c.id === node.parent)) chain.unshift(node);
    return chain;
  })();
  const activeTopId = (() => {
    let node = selectedNode;
    while (node?.parent) node = categories.find((c) => c.id === node.parent);
    return node?.id;
  })();
  const subRow = (() => {
    if (!selectedNode) return [];
    const kids = categories.filter((c) => c.parent === selectedNode.id);
    if (kids.length) return kids;
    return selectedNode.parent ? categories.filter((c) => c.parent === selectedNode.parent) : [];
  })();

  // Plain /shop page 1 (popular order, no filter) is the first slice of the catalogue
  // ShopContext already loads on every page, so it is not requested a second time.
  const { products: catalog, catalogTotal, loading: catalogLoading } = useShop();
  const isPlainFirstPage =
    pageParam === 1 && !searchParam && !selectedCategory && !offersOnly && !maxPrice && !brandParam &&
    (SORT_MAP[sortParam] || 'popular') === 'popular';
  const usesCatalog = isPlainFirstPage && (catalogLoading || catalogTotal != null);

  useEffect(() => {
    if (!usesCatalog) return;
    setLoadError('');
    if (catalogLoading) {
      setLoading(true);
      return;
    }
    setProducts(catalog.slice(0, PAGE_SIZE));
    setBrandName('');
    setTotal(catalogTotal);
    setTotalPages(Math.max(1, Math.ceil(catalogTotal / PAGE_SIZE)));
    setLoading(false);
  }, [usesCatalog, catalogLoading, catalog, catalogTotal]);

  useEffect(() => {
    if (usesCatalog) return undefined;
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    api
      .get('/products', {
        params: {
          view: 'card',
          page: pageParam,
          limit: PAGE_SIZE,
          search: searchParam || undefined,
          category: selectedCategory || undefined,
          sort: SORT_MAP[sortParam] || 'popular',
          onSale: offersOnly ? 'true' : undefined,
          maxPrice: maxPrice || undefined,
          brand: brandParam || undefined,
        },
      })
      .then((res) => {
        if (cancelled) return;
        const data = res.data?.data || {};
        setProducts((data.products || []).map(mapApiProductToStorefront).filter(Boolean));
        setBrandName(brandParam ? data.products?.[0]?.legacyBrand?.name || brandParam : '');
        setTotal(data.total || 0);
        setTotalPages(data.totalPages || 1);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err?.parsedMessage || err?.message || 'Failed to load products');
        setProducts([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [usesCatalog, pageParam, searchParam, selectedCategory, sortParam, offersOnly, maxPrice, brandParam]);

  const updateParams = (patch, resetPage = true) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([key, value]) => {
      if (value) next.set(key, value);
      else next.delete(key);
    });
    if (resetPage) next.delete('page');
    setSearchParams(next);
  };

  const selectCategory = (value) => updateParams({ category: value === 'More' ? '' : value });
  const toggleOffers = () => updateParams({ offers: offersOnly ? '' : '1', sort: '' });
  const setSortBy = (value) => updateParams({ sort: value });
  const goToPage = (page) => {
    updateParams({ page: page > 1 ? String(page) : '' }, false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const pageNumbers = (() => {
    const nums = [];
    const start = Math.max(1, pageParam - 2);
    const end = Math.min(totalPages, start + 4);
    for (let n = start; n <= end; n += 1) nums.push(n);
    return nums;
  })();

  return (
    <div className="min-h-screen bg-white pb-14">
      <div className="site-container pt-3 pb-4">
        <div className="mb-3">
          <div className="flex items-center gap-1.5 font-dm text-[10px] text-[#806653] mb-1 overflow-x-auto whitespace-nowrap scrollbar-none">
            <Link to="/" className="hover:text-[#6F241D]">
              Home
            </Link>
            <span>/</span>
            {trail.length === 0 ? (
              <span className="text-[#8B2E1E] font-medium">Shop</span>
            ) : (
              <>
                <Link to="/shop" className="hover:text-[#6F241D]">
                  Shop
                </Link>
                {trail.map((node, i) => (
                  <React.Fragment key={node.id}>
                    <span>/</span>
                    {i === trail.length - 1 ? (
                      <span className="text-[#8B2E1E] font-medium">{node.name}</span>
                    ) : (
                      <Link to={`/shop?category=${encodeURIComponent(node.name)}`} className="hover:text-[#6F241D]">
                        {node.name}
                      </Link>
                    )}
                  </React.Fragment>
                ))}
              </>
            )}
          </div>
          <h1 className="font-playfair font-semibold text-[18px] sm:text-2xl text-[#3F261B] leading-tight">
            {brandParam
              ? `${brandName || brandParam}${selectedCategory ? ` — ${selectedNode?.name || selectedCategory}` : ''}`
              : maxPrice && !offersOnly
              ? `Under ₹${maxPrice.toLocaleString('en-IN')}${selectedCategory ? ` in ${selectedNode?.name || selectedCategory}` : ''}`
              : offersOnly
              ? `Offers on ${selectedNode?.name || selectedCategory || 'everything'}`
              : selectedCategory
                ? `${selectedNode?.name || selectedCategory} Collection`
                : 'Authentic Rajasthani Pottery & Crafts'}
          </h1>
          {/* Opening line of the plain /shop page (same text as its meta description and the
              server HTML), so the page starts with what it offers (#720, #322). */}
          {!selectedCategory && !brandParam && !offersOnly && !maxPrice && !searchParam && (
            <p className="font-dm text-[12px] sm:text-[13px] text-[#4A3A30] mt-1 max-w-2xl">
              Browse the full Jaipurio catalogue: marble idols, terracotta and mitti pottery, home decor, jewellery and gifts handcrafted by Rajasthani artisans.
            </p>
          )}
          <p className="font-dm text-[11px] text-[#806653] mt-0.5">
            {loading ? 'Loading…' : `Showing ${products.length} of ${total} ${offersOnly ? 'discounted' : 'handmade'} products`}
          </p>
        </div>

        {/* Top-level categories */}
        <div
          className="flex gap-1.5 overflow-x-auto scrollbar-none pb-2 -mx-0.5 px-0.5 mb-1"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          {[{ id: 'all', name: 'All', value: '' }, ...topLevel.map((c) => ({ id: c.id, name: c.name, value: c.name }))].map((cat) => {
            const active = cat.id === 'all' ? !selectedCategory : cat.id === activeTopId;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => selectCategory(cat.value)}
                className={`shrink-0 px-3 py-1.5 rounded-full font-dm text-[11px] font-semibold transition-colors ${
                  active
                    ? 'bg-[#6F241D] text-white'
                    : 'bg-white text-[#3F261B] border border-[#E8E2D9] hover:border-[#6F241D]/40'
                }`}
              >
                {cat.name}
              </button>
            );
          })}
        </div>

        {/* Sub-categories of the selected category */}
        {subRow.length > 0 && (
          <div
            className="flex gap-1.5 overflow-x-auto scrollbar-none pb-2 -mx-0.5 px-0.5 mb-2"
            style={{ WebkitOverflowScrolling: 'touch' }}
          >
            {subRow.map((cat) => {
              const active = selectedNode?.id === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => selectCategory(cat.name)}
                  className={`shrink-0 px-2.5 py-1 rounded-full font-dm text-[10px] font-medium transition-colors ${
                    active
                      ? 'bg-[#C45C6A] text-white'
                      : 'bg-[#F7EFE0] text-[#5B4638] hover:bg-[#EFE3CC]'
                  }`}
                >
                  {cat.name}
                  <span className="ml-1 opacity-60">{cat.count}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 mb-3 py-2 border-y border-[#EFEAE3]">
          <div className="flex items-center gap-2 font-dm text-[11px] text-[#5B4638] min-w-0">
            <SlidersHorizontal size={13} className="shrink-0" />
            <span className="font-medium whitespace-nowrap">{total} items</span>
            <button
              type="button"
              onClick={toggleOffers}
              aria-pressed={offersOnly}
              className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-semibold border transition-colors ${
                offersOnly ? 'bg-[#C45C6A] border-[#C45C6A] text-white' : 'bg-white border-[#E8E2D9] text-[#5B4638] hover:border-[#C45C6A]/50'
              }`}
            >
              {offersOnly ? 'On offer ✕' : 'On offer'}
            </button>
          </div>
          <select
            value={sortParam}
            onChange={(e) => setSortBy(e.target.value)}
            className="font-dm bg-white border border-[#E8E2D9] rounded-lg px-2.5 py-1 text-[11px] font-medium text-[#3F261B] focus:outline-none focus:border-[#6F241D]"
          >
            <option value="popular">Most Popular</option>
            <option value="discount">Biggest Discount</option>
            <option value="new">Newest</option>
            <option value="rating">Highest Rated</option>
            <option value="price-low">Price: Low to High</option>
            <option value="price-high">Price: High to Low</option>
          </select>
        </div>

        {loadError ? (
          <div className="text-center py-12 border border-red-100 rounded-xl bg-red-50">
            <p className="font-playfair text-lg text-red-700">Couldn't load products</p>
            <p className="font-dm text-[11px] text-red-500 mt-1">{loadError}</p>
          </div>
        ) : !loading && products.length === 0 ? (
          <div className="text-center py-12 border border-[#E8E2D9] rounded-xl bg-white">
            <p className="font-playfair text-lg text-[#3F261B]">No products found</p>
            <p className="font-dm text-[11px] text-[#806653] mt-1 mb-3">
              Try another category or clear filters.
            </p>
            <button
              type="button"
              onClick={() => selectCategory('')}
              className="font-dm text-[11px] font-semibold bg-[#6F241D] text-white px-4 py-2 rounded-lg"
            >
              View All
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-3">
            {(loading ? [] : products).map((product) => (
              <ProductCard key={product._id} product={product} />
            ))}
          </div>
        )}

        {!loading && !loadError && totalPages > 1 ? (
          <div className="flex items-center justify-center gap-1.5 mt-6">
            <button
              type="button"
              onClick={() => goToPage(pageParam - 1)}
              disabled={pageParam <= 1}
              className="w-8 h-8 flex items-center justify-center rounded-lg border border-[#E8E2D9] text-[#3F261B] disabled:opacity-30"
            >
              <ChevronLeft size={16} />
            </button>
            {pageNumbers.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => goToPage(n)}
                className={`w-8 h-8 flex items-center justify-center rounded-lg font-dm text-[12px] font-semibold ${
                  n === pageParam
                    ? 'bg-[#6F241D] text-white'
                    : 'border border-[#E8E2D9] text-[#3F261B] hover:border-[#6F241D]/40'
                }`}
              >
                {n}
              </button>
            ))}
            <button
              type="button"
              onClick={() => goToPage(pageParam + 1)}
              disabled={pageParam >= totalPages}
              className="w-8 h-8 flex items-center justify-center rounded-lg border border-[#E8E2D9] text-[#3F261B] disabled:opacity-30"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        ) : null}

        {/* The category's own text from admin (Admin -> Product categories -> description).
            Before, only the server HTML carried it and the page itself never showed it. */}
        {categoryDescription ? (
          <section
            className="mt-8 max-w-3xl font-dm text-[13px] sm:text-[14px] leading-relaxed text-[#4A3A30] [&_h2]:font-playfair [&_h2]:text-[18px] sm:[&_h2]:text-[22px] [&_h2]:text-[#3F261B] [&_h2]:font-semibold [&_h2]:mb-2 [&_h3]:font-semibold [&_h3]:text-[#3F261B] [&_h3]:mt-4 [&_p]:my-2 [&_ul]:my-2 [&_ul]:pl-5 [&_ul]:list-disc [&_a]:text-[#8B2E3A] [&_a]:underline"
            dangerouslySetInnerHTML={{ __html: categoryDescription }}
          />
        ) : null}
      </div>
    </div>
  );
};

export default Shop;
