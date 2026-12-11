const express = require('express');
const mongoose = require('mongoose');
const { protect, authorize } = require('../middlewares/authMiddleware');
const Settings = require('../models/settingsModel');
const Product = require('../models/productModel');
const Inventory = require('../models/inventoryModel');
const Category = require('../models/categoryModel');
const Order = require('../models/orderModel');
const Blog = require('../models/blogModel');
const { stockStatusFromQty } = require('../constants/flow');
const { invalidateCatalog, clearAllCatalogCache } = require('../utils/cache');
const { getRedisStatus } = require('../config/redis');
const mailer = require('../utils/mailer');

/*
 * Admin → Settings and Admin → Tools → Export/Import (QA 11 Dec 2026: the pages were static,
 * imports only pretended to work). Everything here reads or changes real data:
 *   GET  /system-info            what the server really runs with (never a secret)
 *   POST /cache/clear            empties the catalogue cache
 *   POST /email/test             sends a test email to the signed-in admin
 *   GET  /export/:type           real rows for products, categories, orders, posts, inventory
 *   POST /import/:type           inventory, prices, categories, products: { rows, apply }
 *                                without apply=true it only previews (nothing is written)
 * Imports never delete anything. Products and categories are only added (never overwritten);
 * prices and stock change only for rows the admin confirmed in the preview.
 */
const router = express.Router();
router.use(protect, authorize('admin'));

const MAX_ROWS = 2000;
const num = (v) => (v === '' || v == null ? NaN : Number(String(v).replace(/[₹,\s]/g, '')));
const str = (v) => String(v ?? '').trim();
const isId = (v) => mongoose.isValidObjectId(v) && String(v).length === 24;
const slugify = (v = '') => String(v).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

const envInt = (k, d) => (Number.isFinite(Number(process.env[k])) && process.env[k] !== '' ? Number(process.env[k]) : d);

router.get('/system-info', async (req, res) => {
  try {
    const redis = getRedisStatus();
    const smtpHost = process.env.SMTP_HOST || '';
    res.json({
      success: true,
      data: {
        email: {
          configured: mailer.isConfigured(),
          host: smtpHost,
          port: smtpHost ? Number(process.env.SMTP_PORT) || 587 : null,
          from: process.env.SMTP_FROM || (process.env.SMTP_USER ? 'SMTP user' : ''),
        },
        media: {
          storage: process.env.MINIO_ENDPOINT || process.env.S3_ENDPOINT ? 'MinIO (S3-compatible) object storage' : 'Server disk (uploads folder)',
          imageOptimizer: process.env.IMGPROXY_URL || process.env.VITE_IMGPROXY_URL ? 'imgproxy (resized WebP/AVIF on the fly)' : 'Off',
          maxUploadMb: 25,
          allowedTypes: 'jpg, jpeg, png, webp, gif, pdf, mp4, mov, avi, mkv, webm',
        },
        cache: {
          engine: redis.connected ? 'Redis' : redis.enabled ? 'Redis (not connected, using memory)' : 'In-memory',
          connected: Boolean(redis.connected),
        },
        rateLimits: {
          enabled: String(process.env.RATE_LIMIT_ENABLED ?? 'true') !== 'false',
          otpPerMinute: envInt('RATE_LIMIT_OTP_MAX', 5),
          loginPerMinute: envInt('RATE_LIMIT_AUTH_MAX', 15),
          publicPerMinute: envInt('RATE_LIMIT_PUBLIC_MAX', 3500),
          appPerMinute: envInt('RATE_LIMIT_APP_MAX', envInt('RATE_LIMIT_MAX', 120)),
          uploadPerMinute: envInt('RATE_LIMIT_UPLOAD_MAX', 20),
        },
        environment: process.env.NODE_ENV || 'development',
        timeZone: 'Asia/Kolkata (IST)',
        currency: 'INR (₹)',
        language: 'English (India)',
        urls: {
          product: '/products/:slug',
          category: '/product-categories/:slug',
          blog: '/blog/:slug',
          page: '/:slug',
        },
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/options', async (req, res) => {
  try {
    const s = await Settings.findOne({}).select('adminOptions googleAnalyticsId').lean();
    res.json({ success: true, data: { adminOptions: s?.adminOptions || {}, googleAnalyticsId: s?.googleAnalyticsId || '' } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/cache/clear', async (req, res) => {
  try {
    await clearAllCatalogCache();
    res.json({ success: true, message: 'Cache cleared. The shop will load fresh data on the next visit.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/email/test', async (req, res) => {
  try {
    const to = req.user?.email;
    if (!to) return res.status(400).json({ success: false, message: 'Your admin account has no email address.' });
    if (!mailer.isConfigured()) {
      return res.status(400).json({ success: false, message: 'Email is not set up on the server yet (SMTP_HOST, SMTP_USER, SMTP_PASS in Coolify).' });
    }
    await mailer.sendMail({
      to,
      subject: 'Jaipurio test email',
      text: 'This is a test email from Jaipurio admin. Email sending works.',
      html: '<p>This is a test email from Jaipurio admin. Email sending works.</p>',
    });
    res.json({ success: true, message: `Test email sent to ${to}.` });
  } catch (error) {
    res.status(500).json({ success: false, message: `Sending failed: ${error.message}` });
  }
});

// ── Exports ─────────────────────────────────────────────────────────────────────
const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const sendCsv = (res, name, headers, rows) => {
  const body = [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="jaipurio-${name}-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(`﻿${body}`);
};

router.get('/export/:type', async (req, res) => {
  try {
    const { type } = req.params;
    if (type === 'products' || type === 'inventory') {
      const products = await Product.find({}).select('name sku slug price salePrice category lifecycle trackQuantity stockStatus vendor').populate('vendor', 'storeName').lean();
      const inv = await Inventory.find({ product: { $in: products.map((p) => p._id) } }).select('product stock trackQuantity').lean();
      const invBy = new Map(inv.map((i) => [String(i.product), i]));
      if (type === 'inventory') {
        return sendCsv(res, 'inventory', ['id', 'sku', 'name', 'stock', 'track_quantity', 'stock_status'],
          products.map((p) => { const i = invBy.get(String(p._id)); return [p._id, p.sku || '', p.name, i ? i.stock : '', (i ? i.trackQuantity : p.trackQuantity) !== false ? 'yes' : 'no', p.stockStatus || '']; }));
      }
      return sendCsv(res, 'products', ['id', 'sku', 'name', 'slug', 'price', 'sale_price', 'category', 'status', 'store', 'stock'],
        products.map((p) => { const i = invBy.get(String(p._id)); return [p._id, p.sku || '', p.name, p.slug || '', p.price, p.salePrice ?? '', p.category || '', p.lifecycle || '', p.vendor?.storeName || 'Jaipurio', i ? i.stock : '']; }));
    }
    if (type === 'categories') {
      const cats = await Category.find({}).select('title slug parent isActive').lean();
      const byId = new Map(cats.map((c) => [String(c._id), c]));
      return sendCsv(res, 'categories', ['id', 'name', 'slug', 'parent', 'active'],
        cats.map((c) => [c._id, c.title, c.slug || '', c.parent ? byId.get(String(c.parent))?.title || '' : '', c.isActive !== false ? 'yes' : 'no']));
    }
    if (type === 'orders') {
      const orders = await Order.find({}).sort({ createdAt: -1 }).limit(5000)
        .select('orderNumber customerName customerPhone user totalPrice paymentMethod paymentStatus orderStatus createdAt orderItems.name orderItems.qty')
        .populate('user', 'name email').lean();
      return sendCsv(res, 'orders', ['order_number', 'date', 'customer', 'email', 'phone', 'items', 'total', 'payment_method', 'payment_status', 'order_status'],
        orders.map((o) => [o.orderNumber || o._id, o.createdAt ? new Date(o.createdAt).toISOString().slice(0, 16).replace('T', ' ') : '', o.customerName || o.user?.name || 'Guest', o.user?.email || '', o.customerPhone || '',
          (o.orderItems || []).map((i) => `${i.name} x ${i.qty}`).join('; '), o.totalPrice, o.paymentMethod || '', o.paymentStatus || '', o.orderStatus || '']));
    }
    if (type === 'posts') {
      const posts = await Blog.find({}).select('title slug category status createdAt').sort({ createdAt: -1 }).lean();
      return sendCsv(res, 'posts', ['id', 'title', 'slug', 'category', 'status', 'created'],
        posts.map((b) => [b._id, b.title || b.name || '', b.slug || '', b.category || '', b.status || '', b.createdAt ? new Date(b.createdAt).toISOString().slice(0, 10) : '']));
    }
    return res.status(404).json({ success: false, message: 'Unknown export type' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ── Imports ─────────────────────────────────────────────────────────────────────
const findProduct = async (row, cache) => {
  const id = str(row.id || row._id || row.product_id);
  const sku = str(row.sku);
  if (id && isId(id)) return Product.findById(id);
  if (sku) {
    if (!cache.has(sku)) cache.set(sku, await Product.find({ sku }).limit(2));
    const hits = cache.get(sku);
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) return 'ambiguous';
  }
  return null;
};

router.post('/import/:type', async (req, res) => {
  try {
    const { type } = req.params;
    const apply = req.body?.apply === true;
    const rows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, MAX_ROWS) : [];
    if (!rows.length) return res.status(400).json({ success: false, message: 'The file has no rows.' });
    const preview = [];
    let changed = 0;
    const skuCache = new Map();

    if (type === 'inventory') {
      for (let i = 0; i < rows.length; i += 1) {
        const r = rows[i];
        const line = i + 2;
        const stock = num(r.stock ?? r.quantity ?? r.qty);
        if (!Number.isFinite(stock) || stock < 0 || !Number.isInteger(stock)) { preview.push({ line, ok: false, note: 'Stock must be a whole number 0 or more' }); continue; }
        const p = await findProduct(r, skuCache);
        if (p === 'ambiguous') { preview.push({ line, ok: false, note: `SKU ${r.sku} is on more than one product; use the id` }); continue; }
        if (!p) { preview.push({ line, ok: false, note: 'Product not found (check id or sku)' }); continue; }
        const inv = await Inventory.findOne({ product: p._id });
        const before = inv ? inv.stock : null;
        const trackRaw = str(r.track_quantity ?? r.track).toLowerCase();
        const track = trackRaw ? !['no', 'false', '0'].includes(trackRaw) : (inv ? inv.trackQuantity !== false : p.trackQuantity !== false);
        preview.push({ line, ok: true, name: p.name, before: before ?? 'not counted', after: stock });
        if (apply && before !== stock) {
          const status = stockStatusFromQty(stock, track);
          await Inventory.findOneAndUpdate(
            { product: p._id },
            { product: p._id, vendor: p.vendor, admin: p.admin, stock, trackQuantity: track, stockStatus: status },
            { upsert: true, setDefaultsOnInsert: true }
          );
          await Product.updateOne({ _id: p._id }, { $set: { trackQuantity: track, stockStatus: status } });
          changed += 1;
        }
      }
      if (apply && changed) invalidateCatalog('products').catch(() => {});
    } else if (type === 'prices') {
      for (let i = 0; i < rows.length; i += 1) {
        const r = rows[i];
        const line = i + 2;
        const price = num(r.price);
        const saleRaw = r.sale_price ?? r.salePrice ?? r.saleprice;
        const sale = saleRaw === undefined || str(saleRaw) === '' ? null : num(saleRaw);
        if (!Number.isFinite(price) || price <= 0) { preview.push({ line, ok: false, note: 'Price must be more than 0' }); continue; }
        if (sale !== null && (!Number.isFinite(sale) || sale <= 0 || sale > price)) { preview.push({ line, ok: false, note: 'Sale price must be more than 0 and not above the price' }); continue; }
        const p = await findProduct(r, skuCache);
        if (p === 'ambiguous') { preview.push({ line, ok: false, note: `SKU ${r.sku} is on more than one product; use the id` }); continue; }
        if (!p) { preview.push({ line, ok: false, note: 'Product not found (check id or sku)' }); continue; }
        const before = `₹${p.price}${p.salePrice ? ` / sale ₹${p.salePrice}` : ''}`;
        const after = `₹${price}${sale ? ` / sale ₹${sale}` : ''}`;
        preview.push({ line, ok: true, name: p.name, before, after });
        if (apply && (p.price !== price || (p.salePrice ?? null) !== sale)) {
          await Product.updateOne({ _id: p._id }, sale === null ? { $set: { price }, $unset: { salePrice: 1 } } : { $set: { price, salePrice: sale } });
          changed += 1;
        }
      }
      if (apply && changed) invalidateCatalog('products').catch(() => {});
    } else if (type === 'categories') {
      const all = await Category.find({}).select('title parent').lean();
      const key = (title, parent) => `${title.toLowerCase()}|${parent || ''}`;
      const have = new Set(all.map((c) => key(c.title, c.parent ? String(c.parent) : '')));
      for (let i = 0; i < rows.length; i += 1) {
        const r = rows[i];
        const line = i + 2;
        const name = str(r.name || r.title);
        if (!name) { preview.push({ line, ok: false, note: 'Name is empty' }); continue; }
        let parentId = '';
        const parentName = str(r.parent);
        if (parentName) {
          const parent = await Category.findOne({ title: new RegExp(`^${parentName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }).select('_id').lean();
          if (!parent) { preview.push({ line, ok: false, note: `Parent "${parentName}" not found` }); continue; }
          parentId = String(parent._id);
        }
        if (have.has(key(name, parentId))) { preview.push({ line, ok: false, note: 'Already exists (left unchanged)' }); continue; }
        preview.push({ line, ok: true, name, before: '—', after: parentName ? `new, under ${parentName}` : 'new' });
        have.add(key(name, parentId));
        if (apply) {
          await Category.create({ title: name, slug: str(r.slug) ? slugify(r.slug) : slugify(name), parent: parentId || null, isActive: true });
          changed += 1;
        }
      }
      if (apply && changed) invalidateCatalog('product-categories').catch(() => {});
    } else if (type === 'products') {
      for (let i = 0; i < rows.length; i += 1) {
        const r = rows[i];
        const line = i + 2;
        const name = str(r.name || r.title);
        const price = num(r.price);
        const category = str(r.category);
        const sku = str(r.sku);
        if (!name || !category || !Number.isFinite(price) || price <= 0) { preview.push({ line, ok: false, note: 'Needs name, category and a price above 0' }); continue; }
        if (sku && (await Product.exists({ sku }))) { preview.push({ line, ok: false, note: `SKU ${sku} already exists (left unchanged)` }); continue; }
        preview.push({ line, ok: true, name, before: '—', after: `new draft, ₹${price}` });
        if (apply) {
          let slug = slugify(str(r.slug) || name) || `product-${Date.now()}`;
          // eslint-disable-next-line no-await-in-loop
          while (await Product.exists({ slug })) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
          const sale = num(r.sale_price ?? r.salePrice);
          await Product.create({
            name,
            slug,
            sku: sku || undefined,
            price,
            ...(Number.isFinite(sale) && sale > 0 && sale <= price ? { salePrice: sale } : {}),
            category,
            description: str(r.description),
            admin: req.user._id,
            lifecycle: 'Draft',
          });
          changed += 1;
        }
      }
    } else {
      return res.status(404).json({ success: false, message: 'Unknown import type' });
    }

    const okRows = preview.filter((p) => p.ok).length;
    res.json({
      success: true,
      data: {
        applied: apply,
        total: rows.length,
        ok: okRows,
        skipped: rows.length - okRows,
        changed,
        truncated: (req.body?.rows || []).length > MAX_ROWS,
        preview: preview.slice(0, 500),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
