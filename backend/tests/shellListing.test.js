// #221 #319 #232 #233 #720 #322: blog list links every post, /shop?category has its
// canonical on the category URL, filtered /shop views are noindex, /shop opens with a line.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pageFor } = require('../routes/seoShellRoutes');

const q = (v) => { const o = { select: () => o, sort: () => o, limit: () => o, lean: async () => v }; return o; };
const cats = [{ _id: 'c1', title: 'Jewellery', slug: 'jewellery', isActive: true }];
const models = (extra = {}) => ({
  Category: { find: () => q(cats), findOne: () => q(null) },
  Product: { distinct: async (f) => (f === 'categoryIds' ? ['c1'] : []), find: () => q([]), findOne: () => q(null) },
  Blog: { find: () => q(extra.blogs || []), findOne: () => q(null) },
});

test('/shop?category=Jewellery: canonical and H1 of the category page', async () => {
  const page = await pageFor('/shop', models(), 'category=Jewellery');
  assert.equal(page.path, '/product-categories/jewellery');
  assert.equal(page.h1, 'Jewellery Collection');
  assert.ok(!page.noindex);
});

test('/shop search, offers, price and sort views are noindex', async () => {
  for (const qs of ['search=vase', 'offers=1', 'maxPrice=999', 'sort=new']) assert.equal((await pageFor('/shop', models(), qs)).noindex, true, qs);
});

test('/shop opens with the catalogue line; /blog links every post', async () => {
  const shop = await pageFor('/shop', models(), '');
  assert.match(shop.text[0], /^Browse the full Jaipurio catalogue/);
  const blogs = Array.from({ length: 224 }, (_, i) => ({ title: `Post ${i}`, slug: `post-${i}` }));
  const blog = await pageFor('/blog', models({ blogs }));
  assert.equal(blog.links.length, 224);
});

test('nginx passes the query string to the shell; blog pagination is real links', () => {
  const conf = fs.readFileSync(path.join(__dirname, '../../frontend/nginx.conf'), 'utf8');
  assert.match(conf, /proxy_set_header X-Shell-Query \$args;/);
  const blog = fs.readFileSync(path.join(__dirname, '../../frontend/src/components/user/BlogSection.jsx'), 'utf8');
  assert.match(blog, /to=\{pageHref\(page \+ 1\)\}/);
});

test('Product schema carries the 14-day return policy from /return-policy (#231)', () => {
  const pdp = fs.readFileSync(path.join(__dirname, '../../frontend/src/components/user/ProductDetail.jsx'), 'utf8');
  assert.match(pdp, /'@type': 'MerchantReturnPolicy'[\s\S]{0,200}merchantReturnDays: 14/);
});
