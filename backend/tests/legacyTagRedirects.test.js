const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const conf = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'legacy-tag-redirects.conf'), 'utf8');
const target = (tag) => (conf.match(new RegExp(`^\\s+"${tag}" "([^"]+)";$`, 'm')) || [])[1] || null;

test('old /product-tags/resting-ganesh (still had Google clicks) goes to the Ganesha category', () => {
  assert.equal(target('resting-ganesh'), '/product-categories/ganesha');
});

test('every mapped tag points at a /product-categories/ page and appears once', () => {
  const rows = [...conf.matchAll(/^\s+"([a-z0-9-]+)" "([^"]+)";$/gm)];
  assert.ok(rows.length > 500);
  const seen = new Set();
  for (const [, tag, to] of rows) {
    assert.match(to, /^\/product-categories\/[a-z0-9-]+$/, tag);
    assert.ok(!seen.has(tag), `duplicate ${tag}`);
    seen.add(tag);
  }
  assert.match(conf, new RegExp(`# ${rows.length} of \\d+ old tags mapped\\.`));
});
