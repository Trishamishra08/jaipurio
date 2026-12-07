// Meta titles are never cut mid-word; leaked markup is removed from descriptions
// (Owner's Work #847).
const test = require('node:test');
const assert = require('node:assert/strict');
const { smartTitle, cleanDescription, hasMarkupJunk } = require('../utils/seoTitle');
const { normalizeSeo } = require('../utils/seoFields');
const { fullTitle, toMetaDescription } = require('../utils/seoShell');
const { planDoc } = require('../scripts/fixMetaTitles');

const GANESHA = 'Marble Ganesha Statue | Premium Temple Grade Idol | Sacred Ganapati Moorti | Traditional Divine Art | Blessing Sculpture';
const JUNK = 'Hand carved marble idol for the home temple. &amp;]:mt-2 list-disc space-y-2 pl-8"&gt;Ships from Jaipur with careful packing.';

const wholeWords = (title, source) => title.split(/\s+\|\s+/).every((seg) => source.includes(seg) || seg === 'Jaipurio');

test('smartTitle: pipe-stuffed name becomes 50-60 chars from its own segments', () => {
  const t = smartTitle(GANESHA);
  assert.ok(t.length >= 50 && t.length <= 60, t);
  assert.ok(t.startsWith('Marble Ganesha Statue'));
  assert.ok(wholeWords(t, GANESHA), t);
});

test('smartTitle: long single segment is cut at a word, never mid-word', () => {
  const name = 'Handmade Jaipur Blue Pottery Tea Cup Set of Six With Saucers For Home Decor And Gifting Buy Online';
  const t = smartTitle(name);
  assert.ok(t.length <= 60);
  assert.ok(name.startsWith(t), t);
  assert.ok(name[t.length] === ' ', 'cut sits on a word boundary');
});

test('smartTitle: unclosed bracket and dangling words are dropped', () => {
  const t = smartTitle('Sandstone Elephant Statue (Large Size, Hand Carved by Master Artisans of Rajasthan) | Garden Decor');
  assert.ok(!t.includes('('));
  assert.ok(!/\b(and|with|of|by)$/i.test(t));
});

test('smartTitle: drops "Best", adds brand only when it fits, short names stay whole', () => {
  assert.equal(smartTitle('Best Blue Pottery Vase'), 'Blue Pottery Vase | Jaipurio');
  const long = smartTitle('Ram Darbar Statue in Marble: Divine Family Masterpiece | Luxury Temple Art | Authentic Indian Craftsmanship');
  assert.equal(long, 'Ram Darbar Statue in Marble: Divine Family Masterpiece');
  assert.ok(!/\bBest\b/.test(smartTitle('The Best Marble Radha Krishna Statue | Best Idol')));
});

test('smartTitle: keeps results unique through the used set', () => {
  const used = new Set();
  const a = smartTitle(GANESHA, { used });
  const b = smartTitle(GANESHA, { used });
  assert.notEqual(a, b);
  assert.ok(b.length <= 60);
});

test('cleanDescription: leaked tag/class text is removed', () => {
  assert.ok(hasMarkupJunk(JUNK));
  const d = cleanDescription(JUNK);
  assert.equal(d, 'Hand carved marble idol for the home temple. Ships from Jaipur with careful packing.');
  assert.ok(!hasMarkupJunk(d));
});

test('cleanDescription: real tags, entities and long text are trimmed at a word, max 160', () => {
  assert.equal(cleanDescription('<p>Brass &amp; copper <b>lamp</b></p>'), 'Brass & copper lamp');
  const long = `<div class="x">${'Handcrafted marble idol with fine detail and a polished finish '.repeat(6)}</div>`;
  const d = cleanDescription(long);
  assert.ok(d.length <= 160);
  assert.ok(!d.includes('<'));
  assert.ok(/\w$/.test(d) && long.replace(/<[^>]+>/g, '').includes(d + ' '), 'ends on a whole word');
});

test('normalizeSeo: no hard cut at 70, junk description cleaned', () => {
  const { general } = normalizeSeo({ seoDescription: JUNK }, GANESHA);
  assert.ok(general.metaTitle.length <= 60);
  assert.notEqual(general.metaTitle, GANESHA.slice(0, 70));
  assert.ok(!hasMarkupJunk(general.metaDescription));
  // A title the admin typed within 60 characters is kept as typed.
  assert.equal(normalizeSeo({ seo: { general: { metaTitle: 'Blue Pottery Vase' } } }).general.metaTitle, 'Blue Pottery Vase');
});

test('render time: title and description are safe even when the stored value is not', () => {
  const t = fullTitle(GANESHA.slice(0, 70));
  assert.ok(t.length <= 60);
  assert.ok(!t.endsWith('Sacr') && wholeWords(t, GANESHA), t);
  assert.ok(!hasMarkupJunk(toMetaDescription(JUNK)));
  assert.ok(!hasMarkupJunk(fullTitle('Marble Idol &amp;]:mt-2 list-disc pl-8">Statue')));
});

test('fix:meta planner: rebuilds hard-cut titles, cleans junk, leaves good records alone', () => {
  const used = new Set();
  const bad = planDoc('product', { name: GANESHA, seoTitle: GANESHA.slice(0, 70), seoDescription: 'Clean description of the Ganesha idol.', seo: { general: { metaTitle: GANESHA.slice(0, 70), metaDescription: JUNK } } }, used);
  assert.ok(bad.set['seo.general.metaTitle'].length <= 60);
  assert.equal(bad.set['seo.general.metaDescription'], 'Clean description of the Ganesha idol.');
  assert.deepEqual(Object.keys(bad.set).filter((k) => /slug|name|price|stock/i.test(k)), []);

  const noClean = planDoc('blog', { name: 'x', seo: { general: { metaDescription: JUNK } } }, used);
  assert.ok(!hasMarkupJunk(noClean.set['seo.general.metaDescription']));

  const good = planDoc('product', { name: GANESHA, seo: { general: { metaTitle: 'Marble Ganesha Statue | Premium Temple Grade Idol | Jaipurio', metaDescription: 'A clean description.' } } }, used);
  assert.deepEqual(good.set, {});
});
