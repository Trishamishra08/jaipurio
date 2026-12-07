// Long product/blog names become <title>s of at most 60 characters, cut at a separator
// or a word, never mid-word (Owner's Work #101, #406, #464).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fullTitle } = require('../utils/seoShell');

test('short titles keep the brand suffix', () => {
  assert.equal(fullTitle('Blue Pottery Vase'), 'Blue Pottery Vase | Jaipurio');
  assert.equal(fullTitle('Jaipurio | Handcrafted Marble'), 'Jaipurio | Handcrafted Marble');
});

test('long titles are cut at a separator, brand only if it fits', () => {
  assert.equal(
    fullTitle('Ram Darbar Statue in Marble: Divine Family Masterpiece | Luxury Temple Art | Authentic Indian Craftsmanship'),
    'Ram Darbar Statue in Marble: Divine Family Masterpiece',
  );
  assert.equal(fullTitle('Brass Hanuman Idol 7.6 Inch | Sacred Dimension | Power'), 'Brass Hanuman Idol 7.6 Inch | Sacred Dimension | Power');
});

test('one long segment is cut at a word', () => {
  const t = fullTitle('Navy Blue Hunting Style Cotton Printed Shirt Men Outdoor Adventure - Rugged Menswear | Jaipurio');
  assert.equal(t, 'Navy Blue Hunting Style Cotton Printed Shirt Men Outdoor');
  for (const s of ['x'.repeat(90), 'Ram Darbar Statue in Marble: Divine Family Masterpiece | Luxury Temple Art']) assert.ok(fullTitle(s).length <= 60);
});

test('frontend uses the same title rule', () => {
  const fe = fs.readFileSync(path.join(__dirname, '../../frontend/src/utils/seo.js'), 'utf8');
  const be = fs.readFileSync(path.join(__dirname, '../utils/seoShell.js'), 'utf8');
  const body = (src) => src.slice(src.indexOf('const shortTitle'), src.indexOf('// end shortTitle')).replace(/\r/g, '');
  assert.ok(body(be).length > 50);
  assert.equal(body(fe), body(be));
});

test('a very short first segment does not leave a bare brand title', () => {
  assert.equal(
    fullTitle('Jaipurio | Handcrafted Marble Idols, Mitti Pottery & Rajasthani Handicrafts'),
    'Jaipurio | Handcrafted Marble Idols, Mitti Pottery',
  );
});
