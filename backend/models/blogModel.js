const mongoose = require('mongoose');
const { seoFields } = require('../utils/seoFields');
const { stripNetworkLinks } = require('../utils/stripNetworkLinks');

const blogFaqSchema = new mongoose.Schema(
  {
    question: { type: String, default: '' },
    answer: { type: String, default: '' },
  },
  { _id: false }
);

const blogSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    title: { type: String, trim: true, default: '' },
    slug: { type: String, trim: true, index: true },
    description: { type: String, default: '' },
    excerpt: { type: String, default: '' },
    content: { type: String, default: '' },
    image: { type: String, default: '' },
    isFeatured: { type: Boolean, default: false },
    categories: [{ type: String, trim: true }],
    category: { type: String, default: '', trim: true },
    tags: [{ type: String, trim: true }],
    author: { type: String, default: 'Admin' },
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    status: {
      type: String,
      enum: ['Published', 'Draft', 'Pending'],
      default: 'Published',
    },
    readTime: { type: String, default: '5 min' },
    faqs: [blogFaqSchema],
    // Per-post summary boxes shown above the article (admin: Edit post →
    // Quick answer & key takeaways). Empty = the box is not shown.
    quickAnswer: {
      heading: { type: String, default: '', trim: true },
      summary: { type: String, default: '', trim: true },
      points: [{ type: String, trim: true }],
    },
    keyTakeaways: [{ type: String, trim: true }],
    seo: seoFields,
    seoTitle: { type: String, default: '' },
    seoDescription: { type: String, default: '' },
    legacyId: { type: Number, index: true },
  },
  { timestamps: true }
);

blogSchema.pre('validate', function syncTitle() {
  if (!this.name && this.title) this.name = this.title;
  if (!this.title && this.name) this.title = this.name;
  if (!this.excerpt && this.description) this.excerpt = this.description;
  if (!this.description && this.excerpt) this.description = this.excerpt;
  if ((!this.categories || !this.categories.length) && this.category) {
    this.categories = [this.category];
  }
  if (!this.category && Array.isArray(this.categories) && this.categories[0]) {
    this.category = this.categories[0];
  }
});

// Owner, 5 Dec 2026: new or edited text cannot add links to the owner's other sites.
// Only fields being written are cleaned; stored posts are not rewritten in bulk.
const CLEAN_FIELDS = ['content', 'description', 'excerpt'];
blogSchema.pre('save', function cleanNetworkLinks() {
  for (const f of CLEAN_FIELDS) {
    if (this.isModified(f) && typeof this[f] === 'string') this[f] = stripNetworkLinks(this[f]);
  }
});
function cleanUpdate() {
  const u = this.getUpdate && this.getUpdate();
  if (!u || Array.isArray(u)) return;
  for (const target of [u, u.$set]) {
    if (!target) continue;
    for (const f of CLEAN_FIELDS) if (typeof target[f] === 'string') target[f] = stripNetworkLinks(target[f]);
  }
}
blogSchema.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], cleanUpdate);

require('../services/contentEvents').watch(blogSchema, 'blog');

module.exports = mongoose.model('Blog', blogSchema);
