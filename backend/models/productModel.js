const mongoose = require('mongoose');
const { PRODUCT_LIFECYCLE, lifecycleToLegacyStatus, stockStatusFromQty } = require('../constants/flow');
const { seoFields } = require('../utils/seoFields');

const productSchema = new mongoose.Schema({
  name: { type: String, required: true },
  title: { type: String },
  slug: { type: String, trim: true },
  price: { type: Number, required: true },
  oldPrice: { type: Number },
  salePrice: { type: Number },
  discountProductPrice: { type: Number },
  costPerItem: { type: Number },
  saleStartDate: { type: Date },
  saleEndDate: { type: Date },
  barcode: { type: String },
  brand: { type: String, default: 'Jaipurio Heritage' },
  // Brand from the old jaipurio.in shop (scripts/importLegacyBrands.js) — powers the old /brands/<slug> URLs.
  legacyBrand: { name: { type: String }, slug: { type: String, index: true } },
  rating: { type: Number },
  reviews: { type: Number },
  image: { type: String, default: '' },
  iconImage: { type: String, default: '' },
  category: { type: String, required: true },
  categoryRef: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Category',
    default: null,
    index: true,
  },
  // Every category this product belongs to PLUS all their ancestors, so a
  // product in "Home & Living > … > Brass Idols > Ganesha" is also found when
  // browsing any parent level. `category`/`categoryRef` stay the single
  // most-specific category (used for labels, breadcrumbs and related items).
  categoryIds: {
    type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }],
    default: [],
    index: true,
  },
  packSize: { type: String },
  careInstructions: { type: String, default: '' },
  shippingNotes: { type: String, default: '' },
  returnNotes: { type: String, default: '' },
  description: { type: String },
  // Product video: an uploaded file (https link from /upload) or a YouTube link. '' = none.
  video: { type: String, default: '' },
  content: { type: String },
  ingredients: { type: String },
  benefits: { type: String },
  dosage: { type: String },
  disclaimer: { type: String },
  hasVariants: { type: Boolean, default: false },
  variants: [{
    sku: String,
    attributes: [{
      attribute: { type: mongoose.Schema.Types.ObjectId, ref: 'EcommerceSpecificationAttribute' },
      name: String,
      value: String,
    }],
    size: String, // legacy, superseded by `attributes`
    price: Number,
    oldPrice: Number,
    salePrice: Number,
    stock: Number,
    weight: Number,
    barcode: String,
    images: [{ type: String }],
    status: { type: String, enum: ['Published', 'Draft'], default: 'Published' },
  }],
  // Non-variant attribute values selected for this product (dynamic, category-driven).
  specifications: [{
    attribute: { type: mongoose.Schema.Types.ObjectId, ref: 'EcommerceSpecificationAttribute' },
    name: String,
    value: mongoose.Schema.Types.Mixed,
  }],
  sku: { type: String },
  images: [{ type: String }],
  prescriptionRequired: { type: Boolean, default: false },
  noRefund: { type: Boolean, default: false },
  codAvailable: { type: Boolean, default: true },
  tags: { type: String },
  tagList: [{ type: String }],
  collections: {
    newArrival: { type: Boolean, default: false },
    bestSellers: { type: Boolean, default: false },
    specialOffer: { type: Boolean, default: false },
  },
  labels: {
    hot: { type: Boolean, default: false },
    new: { type: Boolean, default: false },
    sale: { type: Boolean, default: false },
  },
  bestseller: { type: Boolean, default: false },
  recommended: { type: Boolean, default: false },
  isFeatured: { type: Boolean, default: false },
  vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor' },
  // Copy of Vendor.isBlocked, kept by services/contentEvents.js: a blocked seller's products leave the shop.
  vendorBlocked: { type: Boolean, default: false },
  admin: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  storeName: { type: String },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  lifecycle: { type: String, enum: PRODUCT_LIFECYCLE },
  published: { type: Boolean, default: false },
  rejectReason: { type: String, default: '' },
  warehouse: { type: String, default: '' }, // only what the seller/admin enters
  trackQuantity: { type: Boolean, default: true },
  stockStatus: { type: String, enum: ['In Stock', 'Out of Stock'], default: 'In Stock' },
  weight: { type: Number },
  length: { type: Number },
  width: { type: Number },
  height: { type: Number },
  attributes: [{ name: String, value: String }],
  // Product options from the editor: { name, type, values }. Mixed, because the old
  // definition ({ type: String } inside the entry) made Mongoose expect plain strings and
  // reject every option, and any string saved under it still loads.
  options: { type: [mongoose.Schema.Types.Mixed], default: [] },
  crossSell: { type: String, default: '' },
  related: { type: String, default: '' },
  faqs: { type: String, default: '' },
  minQty: { type: Number },
  maxQty: { type: Number },
  specificationTable: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'EcommerceSpecificationTable',
    default: null,
  },
  seoTitle: { type: String, default: '' },
  seoDescription: { type: String, default: '' },
  seo: seoFields,
}, {
  timestamps: true
});

productSchema.pre('validate', function syncLifecycle() {
  if (this.title && !this.name) this.name = this.title;
  if (this.name && !this.title) this.title = this.name;
  if (!this.lifecycle) {
    this.lifecycle = this.status === 'approved' || this.published ? 'Published'
      : this.status === 'rejected' ? 'Rejected'
      : 'Pending Approval';
  }
  this.status = lifecycleToLegacyStatus(this.lifecycle);
  this.published = this.lifecycle === 'Published';
});

productSchema.methods.applyStock = function applyStock(qty) {
  this.stockStatus = stockStatusFromQty(qty, this.trackQuantity);
  return this.stockStatus;
};

// Essential indexes for fast sorting and memory-efficient querying
productSchema.index({ createdAt: -1 });
productSchema.index({ updatedAt: -1 });
productSchema.index({ sku: 1 });
productSchema.index({ slug: 1 });
productSchema.index({ lifecycle: 1, createdAt: -1 });
productSchema.index({ category: 1, createdAt: -1 });
productSchema.index({ isFeatured: 1, createdAt: -1 });
productSchema.index({ vendor: 1, createdAt: -1 });

require('../services/contentEvents').watch(productSchema, 'product');

module.exports = mongoose.model('Product', productSchema);
