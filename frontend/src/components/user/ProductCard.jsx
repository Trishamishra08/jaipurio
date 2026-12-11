import React from 'react';
import { Heart, Star, ShoppingBag, Minus, Plus } from 'lucide-react';
import { useShop } from '../../context/ShopContext';
import { Link, useNavigate } from 'react-router-dom';
import { productPath, isProductAvailable } from '../../utils/storefrontProduct';
import { mediaUrl } from '../../data/cloudinaryMedia';
import ThumbImg from '../shared/ThumbImg';

const BADGE_STYLES = {
  bestseller: { label: 'Best Seller', className: 'bg-[#E8DCC8]/95 text-[#5C4030]' },
  deal: { label: 'Trending', className: 'bg-[#E8C4B8]/95 text-[#6F241D]' },
  new: { label: 'New Arrival', className: 'bg-[#E8E0B8]/95 text-[#5C4A20]' },
  eco: { label: 'Eco Friendly', className: 'bg-[#D4E0C8]/95 text-[#354B35]' },
};

const getBadge = (product) => {
  if (product.badge === 'bestseller' || product.bestseller) return BADGE_STYLES.bestseller;
  if (product.badge === 'deal') return BADGE_STYLES.deal;
  if (product.badge === 'new') return BADGE_STYLES.new;
  if (product.badge === 'eco' || product.handmade) return BADGE_STYLES.eco;
  return BADGE_STYLES.bestseller;
};

/**
 * Product card — Mulish type like the live jaipurio.in storefront. The photo
 * is shown whole (object-contain) so nothing gets cropped; on hover the card
 * lifts and an "Add to cart" bar slides up over the image. Touch screens have
 * no hover, so they keep the small cart button next to the price.
 */
const ProductCard = ({ product }) => {
  const { addToCart, updateQuantity, removeFromCart, cart, toggleWishlist, isInWishlist } = useShop();
  const navigate = useNavigate();
  const isLiked = isInWishlist(product._id);
  const badge = getBadge(product);
  const off =
    product.oldPrice && product.price && product.oldPrice > product.price
      ? Math.round(((product.oldPrice - product.price) / product.oldPrice) * 100)
      : 0;
  const inStock = isProductAvailable(product);
  const minQty = product.minQty > 1 ? Number(product.minQty) : 1;
  // Once the product is in the bag the card shows − qty + (it used to add 1 more on every tap
  // without showing how many were in the bag).
  const line = (cart || []).find((item) => String(item._id ?? item.id) === String(product._id ?? product.id));
  const inBag = Number(line?.quantity) || 0;
  const add = (e) => {
    e.stopPropagation();
    if (!inStock) return;
    addToCart(product, minQty);
  };
  const plus = (e) => {
    e.stopPropagation();
    updateQuantity(line._id ?? line.id, 1);
  };
  const minus = (e) => {
    e.stopPropagation();
    if (inBag - 1 < minQty) removeFromCart(line._id ?? line.id);
    else updateQuantity(line._id ?? line.id, -1);
  };

  return (
    <div
      onClick={() => navigate(productPath(product))}
      className="bg-white rounded-[10px] overflow-hidden border border-[#E8E2D9] shadow-[0_2px_10px_rgba(62,39,35,0.06)] hover:shadow-[0_12px_28px_rgba(62,39,35,0.14)] hover:-translate-y-1 transition-all duration-300 flex flex-col group cursor-pointer font-mulish"
    >
      <div className="relative w-full aspect-square bg-white overflow-hidden">
        <ThumbImg
          src={mediaUrl(product.image)}
          alt={product.name}
          className="absolute inset-0 w-full h-full object-contain object-center p-2 group-hover:scale-[1.06] transition-transform duration-500"
          loading="lazy"
          decoding="async"
        />

        <span
          className={`absolute top-2 left-2 z-10 px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-bold tracking-wide shadow-sm ${
            !inStock ? 'bg-gray-200 text-gray-600' : off > 0 ? 'bg-[#2E7D32] text-white' : badge.className
          }`}
        >
          {!inStock ? 'Out of stock' : off > 0 ? 'Sale' : badge.label}
        </span>

        <button
          onClick={(e) => {
            e.stopPropagation();
            toggleWishlist(product);
          }}
          className="absolute top-2 right-2 z-10 w-7 h-7 rounded-full bg-white flex items-center justify-center shadow-sm border border-black/[0.04] hover:scale-110 transition-transform"
          aria-label="Wishlist"
        >
          <Heart size={13} className={isLiked ? 'fill-[#C45C6A] text-[#C45C6A]' : 'text-[#3F261B]'} strokeWidth={2} />
        </button>

        {/* Hover add-to-cart bar (pointer devices) */}
        {inStock && !inBag && <button
          onClick={add}
          className="hidden md:flex absolute inset-x-2 bottom-2 z-10 items-center justify-center gap-1.5 rounded-lg bg-[#F5B82E] hover:bg-[#E9A915] text-[#2B1E1A] text-[12px] font-bold py-2 shadow-md translate-y-[130%] opacity-0 group-hover:translate-y-0 group-hover:opacity-100 transition-all duration-300"
          aria-label="Add to cart"
        >
          <ShoppingBag size={15} strokeWidth={2.2} />
          Add to cart
        </button>}
      </div>

      <div className="px-2.5 pt-2 pb-2.5 sm:px-3 sm:pt-2.5 sm:pb-3 flex flex-col flex-1 bg-white border-t border-[#F1ECE4]">
        <h3 className="font-semibold text-[13px] sm:text-[14px] text-[#3F261B] group-hover:text-[#8B2E3A] transition-colors leading-snug line-clamp-2">
          {/* Real link so crawlers follow the canonical /products/<slug> URL */}
          <Link to={productPath(product)} onClick={(e) => e.stopPropagation()} className="hover:underline-offset-2">
            {product.name}
          </Link>
        </h3>

        {product.reviews > 0 && (
          <div className="flex items-center gap-0.5 mt-1">
            <Star size={11} className="fill-[#F5B82E] text-[#F5B82E] shrink-0" />
            <span className="font-semibold text-[11px] text-[#5B4638]">{product.rating}</span>
            <span className="text-[11px] text-[#5B4638]/70">({product.reviews})</span>
          </div>
        )}

        {/* Wraps: on a narrow card the − qty + control goes under the price instead of over it (QA 11 Dec 2026) */}
        <div className="mt-auto pt-1.5 flex flex-wrap items-end justify-between gap-x-2 gap-y-1.5">
          <div className="shrink-0 max-w-full flex items-baseline flex-wrap gap-x-1.5">
            <span className="font-extrabold text-[15px] sm:text-[16px] text-[#8B2E1E] leading-none">
              ₹{Number(product.price || 0).toLocaleString('en-IN')}
            </span>
            {off > 0 && (
              <span className="text-[11px] text-[#9A8B7A] line-through">
                ₹{Number(product.oldPrice).toLocaleString('en-IN')}
              </span>
            )}
          </div>

          {inBag > 0 ? (
            <div
              onClick={(e) => e.stopPropagation()}
              className="shrink-0 ml-auto flex items-center rounded-[6px] border border-[#354B35] overflow-hidden shadow-sm"
            >
              <button
                type="button"
                onClick={minus}
                className="w-7 h-7 flex items-center justify-center bg-[#354B35] text-white active:opacity-80"
                aria-label={inBag - 1 < minQty ? 'Remove from cart' : 'Decrease quantity'}
              >
                <Minus size={14} strokeWidth={2.4} />
              </button>
              <span className="min-w-[26px] px-1 text-center text-[12px] font-bold text-[#2B1E1A]" aria-live="polite">{inBag}</span>
              <button
                type="button"
                onClick={plus}
                className="w-7 h-7 flex items-center justify-center bg-[#354B35] text-white active:opacity-80"
                aria-label="Increase quantity"
              >
                <Plus size={14} strokeWidth={2.4} />
              </button>
            </div>
          ) : (
            <button
              onClick={add}
              disabled={!inStock}
              className="md:hidden disabled:opacity-40 w-7 h-7 shrink-0 rounded-[6px] bg-[#354B35] text-white flex items-center justify-center shadow-sm"
              aria-label={inStock ? 'Add to cart' : 'Out of stock'}
            >
              <ShoppingBag size={16} strokeWidth={2} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default ProductCard;
