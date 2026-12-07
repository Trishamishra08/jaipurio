// Old language-prefixed URLs with a matching English page get a 301, the rest stay 410
// (Owner's Work #139, #285). Order matters: nginx uses the first matching regex location.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const conf = fs.readFileSync(path.join(__dirname, '../../frontend/nginx.conf'), 'utf8');
const LANGS = '(fr|de|es|pt|it|ru|nl|pl|tr|ja|zh|ar)';
const regexLocations = conf
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l.startsWith('location ~* ^/' + LANGS))
  .map((l) => ({ line: l, re: new RegExp(l.replace(/^location ~\* /, '').replace(/ \{$/, ''), 'i') }));

const firstBlock = (p) => {
  const hit = regexLocations.find((x) => x.re.test(p));
  if (!hit) return '';
  const at = conf.indexOf(hit.line);
  return conf.slice(at, conf.indexOf('}', at));
};

test('language-prefixed category URLs 301 to the English category', () => {
  const block = firstBlock('/fr/product-categories/real-silver-poshak/');
  assert.match(block, /return 301 https:\/\/\$host\/product-categories\/\$2;/);
});

test('the old French marketplace guide 301s to the English post', () => {
  const at = conf.indexOf('location = /fr/blog/global-artisan-marketplace-guide');
  assert.ok(at > 0 && at < conf.indexOf('location ~* ^/' + LANGS + '(/|$)'));
  assert.match(conf.slice(at, conf.indexOf('}', at)), /return 301 https:\/\/\$host\/blog\/global-artisan-marketplaces-your-gateway-to-international-markets;/);
});

test('other language URLs still get 410', () => {
  assert.match(firstBlock('/fr/blog/anything-else'), /return 410;/);
  assert.match(firstBlock('/de/'), /return 410;/);
});
