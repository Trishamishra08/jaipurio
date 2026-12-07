// /blog/<mongo id> opens the article in the app; the server HTML must carry that
// article's title and a canonical on its slug URL, not the site default title.
const test = require('node:test');
const assert = require('node:assert/strict');
const { pageFor } = require('../routes/seoShellRoutes');

const query = (value) => {
  const q = { select: () => q, sort: () => q, limit: () => q, lean: async () => value };
  return q;
};
const modelsWith = (blog, seen) => ({
  Blog: {
    findOne: (filter) => {
      seen.push(filter);
      return query(blog);
    },
  },
});

test('blog id URL: article title, canonical on the slug URL', async () => {
  const seen = [];
  const blog = { title: 'Lehariya Sarees', slug: 'lehariya-sarees', content: '<p>Wave print.</p>', status: 'Published' };
  const page = await pageFor('/blog/6aba5a5ea4bfb1f19cc0edad', modelsWith(blog, seen));
  assert.equal(page.title, 'Lehariya Sarees');
  assert.equal(page.h1, 'Lehariya Sarees');
  assert.equal(page.path, '/blog/lehariya-sarees');
  assert.deepEqual(seen[0], { _id: '6aba5a5ea4bfb1f19cc0edad', status: 'Published' });
});

test('slug URL still looks up by slug; old numeric id also checks legacyId', async () => {
  const seen = [];
  const blog = { title: 'A', slug: 'a', content: '' };
  await pageFor('/blog/a', modelsWith(blog, seen));
  await pageFor('/blog/123', modelsWith(blog, seen));
  assert.deepEqual(seen[0], { slug: 'a', status: 'Published' });
  assert.deepEqual(seen[1], { $or: [{ legacyId: 123 }, { slug: '123' }], status: 'Published' });
});

test('missing article or a record without a usable slug leaves the shell alone', async () => {
  assert.equal(await pageFor('/blog/6aba5a5ea4bfb1f19cc0edad', modelsWith(null, [])), null);
  assert.equal(await pageFor('/blog/6aba5a5ea4bfb1f19cc0edad', modelsWith({ title: 'x', slug: '' }, [])), null);
});
