try {
  require('dotenv').config();
} catch {
  // Render injects env vars — dotenv is optional in production
}

const express = require('express');
const cors = require('cors');
const userRoutes = require('./routes/userRoutes');
const categoryRoutes = require('./routes/categoryRoutes');
const productRoutes = require('./routes/productRoutes');
const bannerRoutes = require('./routes/bannerRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const vendorRoutes = require('./routes/vendorRoutes');
const uploadRoutes = require('./routes/uploadRoutes');
const inventoryRoutes = require('./routes/inventoryRoutes');
const orderRoutes = require('./routes/orderRoutes');
const offerRoutes = require('./routes/offerRoutes');
const couponRoutes = require('./routes/couponRoutes');
const blogRoutes = require('./routes/blogRoutes');
const shippingRoutes = require('./routes/shipping.routes');
const adRoutes = require('./routes/adRoutes');
const contactRoutes = require('./routes/contactRoutes');
const faqRoutes = require('./routes/faqRoutes');
const newsletterRoutes = require('./routes/newsletterRoutes');
const thumbRoutes = require('./routes/thumbRoutes');
const countryRoutes = require('./routes/countryRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const { errorHandler } = require('./middlewares/errorHandler');
const { ipRateLimiter } = require('./middlewares/rateLimiter');
const { connectRedis, getRedisStatus } = require('./config/redis');
// Fails fast in production when JWT_ACCESS_SECRET is missing (no known fallback secret).
require('./utils/jwtSecret').jwtSecret();
const connectDB = require('./config/db');
const { freePort } = require('./scripts/free-port');
const ensureDemoAdmin = require('./scripts/ensureDemoAdmin');
const ensureDemoCustomer = require('./scripts/ensureDemoCustomer');
const ensureDefaultRoles = require('./scripts/ensureDefaultRoles');
const ensurePaymentMethods = require('./scripts/ensurePaymentMethods');
const migrateAttributeSetGroups = require('./scripts/migrateAttributeSetGroups');
const ensureCountries = require('./scripts/ensureCountries');
const ensureStates = require('./scripts/ensureStates');
const ensureCities = require('./scripts/ensureCities');
const migrateContactStatus = require('./scripts/migrateContactStatus');

// Initialize Express App
const app = express();
app.disable('x-powered-by');

// Production nginx already sends X-Forwarded-For. Enable only on the server:
// TRUST_PROXY=1
if (process.env.TRUST_PROXY === 'true' || process.env.TRUST_PROXY === '1') {
  app.set('trust proxy', 1);
}

// Connect to Database and cache (server starts after DB connects)
connectRedis().catch(() => {});

// CORS: only our own site (prod, www, staging, localhost in dev). No-Origin requests
// (Android apps) pass. See utils/corsOrigins.js.
app.use(
  cors({
    origin: require('./utils/corsOrigins').corsOrigin,
    credentials: true,
  })
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(ipRateLimiter);

// Claude connector (MCP + OAuth). Off with MCP_ENABLED=false. See backend/mcp/README.md.
app.use(require('./mcp/routes'));

// Routes
app.use('/api/users', userRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/products', productRoutes);
app.use('/api/banners', bannerRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/admin/ai-keys', require('./routes/aiKeyRoutes'));
app.use('/api/vendors', vendorRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/offers', offerRoutes);
app.use('/api/coupons', couponRoutes);
app.use('/api/blogs', blogRoutes);
app.use('/api/shipping', shippingRoutes);
const adminRoutes = require('./routes/adminRoutes');
app.use('/api/admins', adminRoutes);
const testimonialRoutes = require('./routes/testimonialRoutes');
app.use('/api/testimonials', testimonialRoutes);
const notificationRoutes = require('./routes/notificationRoutes');
app.use('/api/notifications', notificationRoutes);
// Alias used by the mobile-app spec: POST /api/v1/fcm-tokens/save { token, platform }
app.post('/api/v1/fcm-tokens/save', require('./middlewares/authMiddleware').protectDevice, require('./controllers/notificationController').saveDevice);
const consultationRoutes = require('./routes/consultationRoutes');
app.use('/api/consultations', consultationRoutes);
const supportTicketRoutes = require('./routes/supportTicketRoutes');
app.use('/api/tickets', supportTicketRoutes);
const instagramPostRoutes = require('./routes/instagramPostRoutes');
app.use('/api/instagram', instagramPostRoutes);
const storeLocationRoutes = require('./routes/storeLocationRoutes');
app.use('/api/locations', storeLocationRoutes);
const policyRoutes = require('./routes/policyRoutes');
app.use('/api/policies', policyRoutes);
const reviewRoutes = require('./routes/reviewRoutes');
app.use('/api/reviews', reviewRoutes);
const returnRoutes = require('./routes/returnRoutes');
app.use('/api/returns', returnRoutes);
const payoutRoutes = require('./routes/payoutRoutes');
app.use('/api/payouts', payoutRoutes);
const incompleteOrderRoutes = require('./routes/incompleteOrderRoutes');
app.use('/api/incomplete-orders', incompleteOrderRoutes);
const ecommerceRoutes = require('./routes/ecommerceRoutes');
app.use('/api/ecommerce', ecommerceRoutes);
const pageRoutes = require('./routes/pageRoutes');
app.use('/api/pages', pageRoutes);
app.use('/api/city-pages', require('./routes/cityPageRoutes'));
const mediaRoutes = require('./routes/mediaRoutes');
// Public thumbnail endpoint — mounted before the (admin) media routes.
app.use('/api/media/thumb', thumbRoutes);
app.use('/api/media', mediaRoutes);
const marketplaceAdminRoutes = require('./routes/marketplaceAdminRoutes');
app.use('/api/marketplace', marketplaceAdminRoutes);
app.use('/api/ads', adRoutes);
const simpleSliderRoutes = require('./routes/simpleSliderRoutes');
app.use('/api/simple-sliders', simpleSliderRoutes);
app.use('/api/contacts', contactRoutes);
app.use('/api/faqs', faqRoutes);
app.use('/api/newsletters', newsletterRoutes);
app.use('/api/countries', countryRoutes);
const stateRoutes = require('./routes/stateRoutes');
app.use('/api/states', stateRoutes);
const cityRoutes = require('./routes/cityRoutes');
app.use('/api/cities', cityRoutes);
const locationImportExportRoutes = require('./routes/locationImportExportRoutes');
app.use('/api/location-tools', locationImportExportRoutes);
const menuRoutes = require('./routes/menuRoutes');
app.use('/api/menus', menuRoutes);
const widgetRoutes = require('./routes/widgetRoutes');
app.use('/api/widgets', widgetRoutes);
app.use('/api/payments', paymentRoutes);
const redirectRoutes = require('./routes/redirectRoutes');
app.use('/api/redirects', redirectRoutes);
const affiliateRoutes = require('./routes/affiliateRoutes');
app.use('/api/affiliates', affiliateRoutes);
const roleRoutes = require('./routes/roleRoutes');
app.use('/api/roles', roleRoutes);
const adminToolsRoutes = require('./routes/adminToolsRoutes');
app.use('/api/admin-tools', adminToolsRoutes);
const jobRoutes = require('./routes/jobRoutes');
app.use('/api/jobs', jobRoutes);
const ledgerRoutes = require('./routes/ledgerRoutes');
app.use('/api/ledger', ledgerRoutes);

const path = require('path');
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Serve robots.txt dynamically from admin settings — but only on the real
// domain. Demo/preview domains block all crawling and carry noindex, so they
// never show up in Google as a duplicate of jaipurio.in.
const { SITE_URL, isIndexableRequest } = require('./utils/siteHost');
const LEGACY_DEFAULT_ROBOTS = `# SEARCH ENGINES — WELCOME
User-agent: Googlebot
Allow: /
User-agent: Bingbot
Allow: /
User-agent: Applebot
Allow: /

# AI SEARCH BOTS — WELCOME (they recommend you to shoppers)
User-agent: OAI-SearchBot
Allow: /
User-agent: PerplexityBot
Allow: /
User-agent: ChatGPT-User
Allow: /

# AI TRAINING BOTS — BLOCKED
User-agent: GPTBot
Disallow: /
User-agent: ClaudeBot
Disallow: /
User-agent: CCBot
Disallow: /
User-agent: Google-Extended
Disallow: /
User-agent: Bytespider
Disallow: /

# BLOCK PRIVATE AREAS
User-agent: *
Disallow: /cart
Disallow: /checkout
Disallow: /customer/
Disallow: /login
Disallow: /register
Disallow: /*?*sort=
Disallow: /*?*filter=

Sitemap: https://jaipurio.in/sitemap.xml`;
const squash = (s) => String(s || '').replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trim();
// The previous built-in default also blocked /login and /register, which kept
// Google from seeing their noindex tag (so the bare URLs stayed in results).
const withoutAuthBlocks = (text) => squash(text).replace(/^Disallow: \/(login|register)\n/gm, '');
const { isOldDefault } = require('./utils/robotsDefaults');
const isLegacyDefaultRobots = (text, currentDefault) =>
  squash(text) === squash(LEGACY_DEFAULT_ROBOTS) ||
  isOldDefault(text, currentDefault) ||
  (squash(text) !== squash(currentDefault) && withoutAuthBlocks(text) === squash(currentDefault));
app.get('/robots.txt', async (req, res) => {
  if (!isIndexableRequest(req)) {
    res.set('X-Robots-Tag', 'noindex, nofollow');
    return res.type('text/plain').send('# Non-production copy of Jaipurio - not for indexing.\nUser-agent: *\nDisallow: /\n');
  }
  try {
    const Settings = require('./models/settingsModel');
    const settings = await Settings.findOne({});
    const currentDefault = Settings.schema.path('robotsTxt').defaultValue;
    let content = settings?.robotsTxt || currentDefault;
    // The old built-in default (separate "Googlebot: Allow /" groups, so the
    // private-area blocks never applied to Google) was saved to the database
    // untouched on many installs. Serve the corrected default in its place;
    // anything an admin actually edited is served as written.
    if (isLegacyDefaultRobots(content, currentDefault)) content = currentDefault;
    // Point the Sitemap line at this site's own sitemap (never another domain's).
    content = content.replace(/^Sitemap:.*$/gim, '').trimEnd() + `\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
    res.type('text/plain').send(content);
  } catch {
    res.type('text/plain').send(`User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
  }
});

// llms.txt — a short plain-text guide to the site for AI assistants/search.
app.get('/llms.txt', async (req, res) => {
  if (!isIndexableRequest(req)) res.set('X-Robots-Tag', 'noindex, nofollow');
  try {
    // Built from live categories, pages and posts (utils/llmsTxt.js), cached 10 minutes.
    const text = await require('./utils/llmsTxt').llmsTxt(
      {
        Category: require('./models/categoryModel'),
        Product: require('./models/productModel'),
        Page: require('./models/pageModel'),
        Blog: require('./models/blogModel'),
      },
      SITE_URL
    );
    return res.type('text/plain').send(text);
  } catch {
    // Database trouble: the fixed guide below.
  }
  res.type('text/plain').send(
    [
      '# Jaipurio',
      '',
      '> Jaipurio is an online bazaar for authentic handcrafted products from Jaipur and Rajasthan: marble idols and temples, terracotta and mitti pottery, home decor, jewellery and gifts, sold by verified artisans and sellers with pan-India delivery.',
      '',
      '## Main pages',
      `- [Home](${SITE_URL}/): featured categories, deals and new arrivals`,
      `- [Shop](${SITE_URL}/shop): full catalogue with category filters`,
      `- [Blog](${SITE_URL}/blog): guides on Rajasthani crafts, care and gifting`,
      `- [About](${SITE_URL}/about): who we are`,
      `- [Contact](${SITE_URL}/contact): customer support`,
      '',
      '## Policies',
      `- [Return policy](${SITE_URL}/return-policy)`,
      `- [Privacy policy](${SITE_URL}/privacy-policy)`,
      '',
      '## Sitemap',
      `- [XML sitemap](${SITE_URL}/sitemap.xml): every product, category and blog post`,
      '',
    ].join('\n')
  );
});

// Sitemaps (products/categories/brands/blog) — public, reached via a Vercel
// rewrite exception so the SPA catch-all doesn't swallow these paths.
const sitemapRoutes = require('./routes/sitemapRoutes');
app.use('/', sitemapRoutes);

// Storefront page HTML with each page's own title, canonical, H1 and text
// (nginx serves it instead of the bare index.html; see utils/seoShell.js).
app.use('/', require('./routes/seoShellRoutes'));

// Root Route
app.get('/', (req, res) => {
  res.send('API is running...');
});

app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    uptime: process.uptime(),
    cache: getRedisStatus()
  });
});

// Unknown /api/* routes: JSON 404 (was Express's HTML "Cannot GET"). Last route, before errors.
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, message: 'Not found' });
});

// Error Handling Middleware
app.use(errorHandler);

const PORT = Number(process.env.PORT) || 5000;

const startServer = () => {
  // freePort is local-dev only — on Render/VPS the platform assigns PORT
  if (process.env.NODE_ENV !== 'production') {
    freePort(PORT);
  }
  const server = app.listen(PORT);

  server.once('listening', () => {
    console.log(`Server running on port ${PORT}`);
    require('./utils/scheduler').startScheduler();
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Stop the other process and retry.`);
    } else {
      console.error('Server error:', err);
    }
    process.exit(1);
  });
};

connectDB()
  .then(() => ensureDemoAdmin())
  .then(() => ensureDemoCustomer())
  .then(() => ensureDefaultRoles())
  .then(() => ensurePaymentMethods())
  .then(() => migrateAttributeSetGroups())
  .then(() => ensureCountries())
  .then(() => ensureStates())
  .then(() => ensureCities())
  .then(() => migrateContactStatus())
  .then(startServer)
  .catch((err) => {
  console.error(`Database connection failed: ${err.message}`);
  process.exit(1);
});

