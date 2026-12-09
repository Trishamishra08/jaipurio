const test = require('node:test');
const assert = require('node:assert/strict');
const { renderShell, paragraphs } = require('../utils/seoShell');
const { pageFor } = require('../routes/seoShellRoutes');

const SHELL = `<!doctype html>
<html lang="en">
  <head>
    <title>Jaipurio | Handcrafted Marble, Mitti &amp; Rajasthani Handicrafts</title>
    <meta name="description" content="default" />
    <meta property="og:title" content="default" />
    <meta property="og:description" content="default" />
    <meta property="og:type" content="website" />
    <meta property="og:image" content="/jaipurio_banner.png" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/assets/index.js"></script>
  </body>
</html>`;

// Minimal stand-in for mongoose queries: find/findOne(...).select().sort().limit().lean()
const query = (value) => {
  const q = { select: () => q, sort: () => q, limit: () => q, lean: async () => value };
  return q;
};
const fakeModels = ({ product = null, category = null, products = [], blog = null, blogs = [], page = null, categories = [] } = {}) => ({
  Product: {
    findOne: () => query(product),
    find: () => query(products),
    distinct: async (field) => (field === 'categoryIds' ? categories.map((c) => c._id) : []),
  },
  Category: { findOne: () => query(category), find: () => query(categories) },
  Blog: { findOne: () => query(blog), find: () => query(blogs) },
  Page: { findOne: () => query(page) },
});

test('product page: own title, description, canonical, one H1 with the product name, body text', async () => {
  const m = fakeModels({
    product: { _id: 'p1', name: 'Makrana Marble Ganesh Idol', slug: 'makrana-marble-ganesh', description: '<p>Hand carved in Jaipur.</p><p>12 inch, white marble.</p>', image: '/images/g.jpg', seo: {} },
  });
  const page = await pageFor('/products/makrana-marble-ganesh', m);
  const html = renderShell(SHELL, page, 'https://jaipurio.in');
  assert.match(html, /<title>Makrana Marble Ganesh Idol \| Jaipurio<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/jaipurio\.in\/products\/makrana-marble-ganesh" \/>/);
  assert.match(html, /<meta name="description" content="Hand carved in Jaipur\. 12 inch, white marble\." \/>/);
  assert.equal((html.match(/<h1>/g) || []).length, 1);
  assert.match(html, /<div id="root"><main data-ssr="true"><h1>Makrana Marble Ganesh Idol<\/h1><p>Hand carved in Jaipur\.<\/p><p>12 inch, white marble\.<\/p>/);
  assert.match(html, /"@type":"BreadcrumbList"/);
  assert.equal((html.match(/<title>/g) || []).length, 1, 'one title only');
});

test('product page links like its breadcrumb and related row: home, shop, its category, same-category products', async () => {
  const m = fakeModels({
    product: { _id: 'p1', name: 'Red Surya Cufflinks', slug: 'red-surya', categoryRef: 'c1', category: 'Cufflinks', description: 'x', seo: {} },
    category: { _id: 'c1', title: 'Cufflinks', slug: 'cufflinks' },
    products: [{ name: 'Red Surya Cufflinks', slug: 'red-surya' }, { name: 'Blue Surya Cufflinks', slug: 'blue-surya' }, { name: 'Bad', slug: 'a b' }],
  });
  const page = await pageFor('/products/red-surya', m);
  const hrefs = page.links.map((l) => l.href);
  assert.deepEqual(hrefs, ['/', '/shop', '/product-categories/cufflinks', '/products/blue-surya']);
});

test('product with no category record still links home and shop', async () => {
  const m = fakeModels({ product: { _id: 'p1', name: 'Idol', slug: 'idol', description: 'x', seo: {} } });
  const page = await pageFor('/products/idol', m);
  assert.deepEqual(page.links.map((l) => l.href), ['/', '/shop']);
});

test('admin SEO title and description win, like ProductDetail.jsx', async () => {
  const m = fakeModels({ product: { _id: 'p1', name: 'Idol', slug: 'idol', description: 'x', seo: { general: { metaTitle: 'Marble Ganesh Idol for Home Temple', metaDescription: 'Owner text.' } } } });
  const html = renderShell(SHELL, await pageFor('/products/idol', m), 'https://jaipurio.in');
  assert.match(html, /<title>Marble Ganesh Idol for Home Temple \| Jaipurio<\/title>/);
  assert.match(html, /content="Owner text\."/);
});

test('stored text is escaped: no tag or script from the database reaches the page', async () => {
  const m = fakeModels({ product: { _id: 'p1', name: '<img src=x onerror=alert(1)>', slug: 'x', description: '"><script>alert(1)</script>', seo: {} } });
  const html = renderShell(SHELL, await pageFor('/products/x', m), 'https://jaipurio.in');
  assert.ok(!/<img src=x/.test(html));
  assert.ok(!/<script>alert/.test(html));
});

test('JSON-LD cannot close its script tag early', async () => {
  const m = fakeModels({ blog: { title: 'A </script><script>alert(1)</script>', slug: 'a', content: '<p>Text</p>' } });
  const html = renderShell(SHELL, await pageFor('/blog/a', m), 'https://jaipurio.in');
  assert.ok(!html.includes('</script><script>alert(1)'));
});

test('unknown product, unpublished blog and app screens leave the shell untouched', async () => {
  const m = fakeModels();
  assert.equal(await pageFor('/products/nope', m), null);
  assert.equal(await pageFor('/blog/nope', m), null);
  for (const p of ['/admin', '/vendor/dashboard', '/vendor/login']) assert.equal(await pageFor(p, m), null, p);
  assert.equal(renderShell(SHELL, null, 'https://jaipurio.in'), SHELL);
});

test('category page lists its live products as links', async () => {
  const m = fakeModels({
    category: { _id: 'c1', title: 'Terracotta Planters', slug: 'terracotta-planters', description: '' },
    products: [{ name: 'Round Planter', slug: 'round-planter' }, { name: 'Bad slug', slug: 'has space' }],
  });
  const html = renderShell(SHELL, await pageFor('/product-categories/terracotta-planters', m), 'https://jaipurio.in');
  assert.match(html, /<title>Buy Handcrafted Terracotta Planters Online \| Jaipurio<\/title>/);
  assert.match(html, /<h1>Terracotta Planters Collection<\/h1>/);
  assert.match(html, /<a href="\/products\/round-planter">Round Planter<\/a>/);
  assert.ok(!html.includes('has space'));
});

test('empty category (row 913, /product-categories/home-decor) is noindex; a category with products is not', async () => {
  const empty = fakeModels({ category: { _id: 'c2', title: 'Home Decor', slug: 'home-decor', description: '' }, products: [] });
  const html = renderShell(SHELL, await pageFor('/product-categories/home-decor', empty), 'https://jaipurio.in');
  assert.match(html, /<meta name="robots" content="noindex/);
  const full = fakeModels({ category: { _id: 'c1', title: 'Terracotta Planters', slug: 'terracotta-planters', description: '' }, products: [{ name: 'Round Planter', slug: 'round-planter' }] });
  assert.ok(!(await pageFor('/product-categories/terracotta-planters', full)).noindex);
});

test('CMS page: /about reads the about-us page, canonical is the sitemap address /about-us', async () => {
  let asked = null;
  const m = fakeModels();
  m.Page.findOne = (q) => {
    asked = q.slug;
    return query({ name: 'About Jaipurio', slug: 'about-us', content: '<p>We work with potters in Jaipur.</p>' });
  };
  const html = renderShell(SHELL, await pageFor('/about', m), 'https://jaipurio.in');
  assert.equal(asked, 'about-us');
  assert.match(html, /<link rel="canonical" href="https:\/\/jaipurio\.in\/about-us" \/>/);
  assert.match(html, /<h1>About Jaipurio<\/h1><p>We work with potters in Jaipur\.<\/p>/);
});

test('home page has the Organization schema and category links', async () => {
  const m = fakeModels({ categories: [{ _id: 'c1', title: 'Marble Idols', slug: 'marble-idols' }] });
  const html = renderShell(SHELL, await pageFor('/', m), 'https://jaipurio.in');
  assert.match(html, /"@type":"Organization"/);
  assert.match(html, /<link rel="canonical" href="https:\/\/jaipurio\.in\/" \/>/);
  assert.match(html, /<a href="\/product-categories\/marble-idols">Marble Idols<\/a>/);
});

test('paragraphs keep block breaks and stop at the size limit', () => {
  assert.deepEqual(paragraphs('<h2>One</h2><p>Two &amp; three</p><ul><li>Four</li></ul>'), ['One', 'Two & three', 'Four']);
  assert.deepEqual(paragraphs('<p>aaaa</p><p>bbbb</p>', 5), ['aaaa']);
});

test('missing records are real 404s; app screens and fixed pages are not', () => {
  const { isRecordPath } = require('../routes/seoShellRoutes');
  for (const p of ['/products/not-a-product', '/product/abc', '/product-categories/old-cat', '/cate-365-375', '/some-old-page/', '/blog/x', '/blog/draft-post']) {
    assert.equal(isRecordPath(p), true, p);
  }
  for (const p of ['/', '/home', '/shop', '/cart', '/checkout', '/profile', '/about', '/privacy-policy', '/return-policy', '/blog', '/shop/dubai', '/vendor/dashboard', '/product-categories']) {
    assert.equal(isRecordPath(p), false, p);
  }
});

test('"/" gets the home page shell: one H1, canonical to /, Organization and WebSite schema', async () => {
  const page = await pageFor('/', fakeModels({ categories: [] }));
  assert.ok(page, 'the root path must not be left as the bare shell');
  assert.equal(page.path, '/');
  assert.deepEqual(page.jsonLd.map((b) => b['@type']), ['Organization', 'WebSite']);
  const html = renderShell(SHELL, page, 'https://jaipurio.in');
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  assert.match(html, /<link rel="canonical" href="https:\/\/jaipurio\.in\/" \/>/);
  assert.match(html, /"@type":"WebSite"/);
});

test('nginx: "/" is the home page (API shell, no redirect for anyone) and /home is a 301 to "/"', () => {
  const conf = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../frontend/nginx.conf'), 'utf8');
  const root = conf.slice(conf.indexOf('location = / {'), conf.indexOf('location = /home'));
  assert.doesNotMatch(root, /return 301/);
  assert.match(conf, /location = \/home \{\s*return 301 https:\/\/\$host\/\$is_args\$args;/);
  assert.match(root, /try_files \/__no_such_file__ @shell;/);
  assert.doesNotMatch(root, /try_files \/index\.html/);
});

test('contact page: own title, one H1, address, phone and email in the server HTML (owner rows #466, #476, #622)', async () => {
  const page = await pageFor('/contact', fakeModels());
  const html = renderShell(SHELL, page, 'https://jaipurio.in');
  assert.match(html, /<link rel="canonical" href="https:\/\/jaipurio\.in\/contact" \/>/);
  assert.equal((html.match(/<h1>/g) || []).length, 1);
  assert.match(html, /<h1>Contact Us<\/h1>/);
  // Same Niwaru Road address as the footer (frontend/src/data/footerDefaults.js)
  assert.match(html, /133-134, Flat No\. F1, Jandu 4 Apartment, Ashok Nagar, Niwaru Road, Jaipur, Rajasthan 302012/);
  assert.match(html, /href="tel:\+919929949258"/);
  assert.match(html, /href="mailto:info@jaipurio\.com"/);
});

test('home: Organization schema carries the contact page details, text and a tap-to-call link (owner rows #676, #725, #726)', async () => {
  const page = await pageFor('/', fakeModels());
  const org = page.jsonLd.find((j) => j['@type'] === 'Organization');
  assert.equal(org.telephone, '+91 9929949258');
  assert.equal(org.email, 'info@jaipurio.com');
  assert.equal(org.address.postalCode, '302012');
  assert.ok(page.text.length >= 2);
  assert.ok(page.links.some((l) => l.href === 'tel:+919929949258'));
  const html = renderShell(SHELL, page, 'https://jaipurio.in');
  assert.equal((html.match(/<h1>/g) || []).length, 1);
});

test('long stored titles are cut at a natural break to 60 characters or less (owner rows #101, #406, #464)', () => {
  const { fullTitle, fitTitle } = require('../utils/seoShell');
  const long = 'Ram Darbar Statue in Marble: Divine Family Masterpiece | Luxury Temple';
  assert.equal(fullTitle(long), 'Ram Darbar Statue in Marble: Divine Family Masterpiece');
  assert.ok(fitTitle('Word '.repeat(30)).length <= 60);
  assert.equal(fullTitle('Sign In'), 'Sign In | Jaipurio');
  assert.equal(fullTitle('x'.repeat(10) + ' ' + 'y'.repeat(70)).length <= 60, true);
});

test('account screens: own title, description and H1, noindex and no canonical (owner rows #460, #623, #234, #225)', async () => {
  const m = fakeModels();
  const seen = new Set();
  for (const p of ['/login', '/register', '/orders', '/wishlist', '/profile', '/checkout']) {
    const page = await pageFor(p, m);
    const html = renderShell(SHELL, page, 'https://jaipurio.in');
    assert.match(html, /<meta name="robots" content="noindex, follow" \/>/, p);
    assert.doesNotMatch(html, /rel="canonical"/, p);
    assert.equal((html.match(/<h1>/g) || []).length, 1, p);
    seen.add(html.match(/<title>(.*?)<\/title>/)[1]);
    seen.add(html.match(/name="description" content="(.*?)"/)[1]);
  }
  assert.equal(seen.size, 12, 'every screen has its own title and description');
});

test('product page carries Product schema from the record: price, stock, brand, images', async () => {
  const m = fakeModels({ product: { _id: 'p1', name: 'Brass Diya', slug: 'brass-diya', description: 'Hand made.', image: '/i/a.jpg', images: ['/i/b.jpg'], price: 499, sku: 'BD-1', brand: 'Jaipurio Heritage', stockStatus: 'In Stock', reviews: 0, seo: {} } });
  const html = renderShell(SHELL, await pageFor('/products/brass-diya', m), 'https://jaipurio.in');
  const ld = JSON.parse(html.match(/data-page-schema="true">(.*?)<\/script>/)[1]);
  assert.equal(ld['@type'], 'Product');
  assert.equal(ld.offers.price, '499');
  assert.equal(ld.offers.availability, 'https://schema.org/InStock');
  assert.deepEqual(ld.image, ['https://jaipurio.in/i/a.jpg', 'https://jaipurio.in/i/b.jpg']);
  assert.equal(ld.aggregateRating, undefined, 'no rating until someone reviewed');
  const none = await pageFor('/products/brass-diya', fakeModels({ product: { _id: 'p1', name: 'X', slug: 'x', description: 'y', seo: {} } }));
  assert.equal(none.jsonLd.filter(Boolean).length, 1, 'no price, no Product schema');
});

test('blog post opened by its id gets the slug as canonical', async () => {
  const m = fakeModels({ blog: { title: 'Care for marble', slug: 'care-for-marble', content: '<p>Wipe softly.</p>' } });
  const html = renderShell(SHELL, await pageFor('/blog/6aba542dac63cf455f4a2e89', m), 'https://jaipurio.in');
  assert.match(html, /rel="canonical" href="https:\/\/jaipurio\.in\/blog\/care-for-marble"/);
});

test('/return-policy (refund-policy page) has its canonical on /refund-policy', async () => {
  const m = fakeModels({ page: { name: 'Refund Policy', slug: 'refund-policy', content: '<p>14 days.</p>' } });
  const html = renderShell(SHELL, await pageFor('/return-policy', m), 'https://jaipurio.in');
  assert.match(html, /<link rel="canonical" href="https:\/\/jaipurio\.in\/refund-policy" \/>/);
});

test('product schema: price is what checkout charges, real stock, seller store name, returns, shipping, category crumb', async () => {
  const product = {
    _id: 'p1', name: 'Blue Pottery Vase', slug: 'blue-vase', description: 'x', price: 1200, salePrice: 900, oldPrice: 1500,
    trackQuantity: true, stockStatus: 'In Stock', vendor: '64b000000000000000000001', categoryRef: 'c1', category: 'Pottery', reviews: 0, seo: {},
  };
  const m = fakeModels({ product, category: { _id: 'c1', title: 'Pottery', slug: 'pottery' } });
  m.Inventory = { findOne: () => query({ stock: 0, trackQuantity: true }) };
  m.Vendor = { findById: () => query({ storeName: 'Kripal Kumbh' }) };
  m.Settings = { findOne: () => query({ deliveryCharge: 50, freeDeliveryThreshold: 1000 }) };
  const page = await pageFor('/products/blue-vase', m);
  const ld = page.jsonLd[0];
  assert.equal(ld.offers.price, '900');
  assert.equal(ld.offers.availability, 'https://schema.org/OutOfStock');
  assert.equal(ld.offers.seller.name, 'Kripal Kumbh');
  assert.equal(ld.offers.hasMerchantReturnPolicy.merchantReturnDays, 14);
  assert.equal(ld.offers.shippingDetails.shippingRate.value, '50');
  const crumbs = page.jsonLd[1].itemListElement.map((i) => i.name);
  assert.deepEqual(crumbs, ['Home', 'Shop', 'Pottery', 'Blue Pottery Vase']);

  // A sale price at or above the list price is not charged; stock on a variant keeps it in stock.
  const m2 = fakeModels({ product: { ...product, salePrice: 1300, variants: [{ stock: 3, status: 'Published' }] } });
  m2.Inventory = { findOne: () => query({ stock: 0, trackQuantity: true }) };
  const ld2 = (await pageFor('/products/blue-vase', m2)).jsonLd[0];
  assert.equal(ld2.offers.price, '1200');
  assert.equal(ld2.offers.availability, 'https://schema.org/InStock');
  assert.equal(ld2.offers.shippingDetails, undefined, 'no settings, no shipping details');
});

test('product schema: stock never entered (no Inventory row) is InStock when the product says In Stock', async () => {
  const product = { _id: 'p2', name: 'Mitti Matka', slug: 'mitti-matka', description: 'x', price: 800, trackQuantity: true, stockStatus: 'In Stock', reviews: 0, seo: {} };
  const m = fakeModels({ product });
  m.Inventory = { findOne: () => query(null) };
  const ld = (await pageFor('/products/mitti-matka', m)).jsonLd[0];
  assert.equal(ld.offers.availability, 'https://schema.org/InStock');
});
