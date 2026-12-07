const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', '..', p), 'utf8');
const homeTitle = (src) => (src.match(/title: '(Jaipurio \| [^']+)'/) || [])[1];

test('home title is 30-60 chars and the same in the server shell and the React page', () => {
  const shell = homeTitle(read('backend/routes/seoShellRoutes.js'));
  const react = homeTitle(read('frontend/src/components/user/Home.jsx'));
  assert.ok(shell, 'shell home title found');
  assert.equal(react, shell);
  assert.ok(shell.length >= 30 && shell.length <= 60, `${shell.length} chars`);
});

test('fallback title in index.html is 30-60 chars and differs from the home title', () => {
  const raw = (read('frontend/index.html').match(/<title>([^<]+)<\/title>/) || [])[1].replace(/&amp;/g, '&');
  assert.ok(raw.length >= 30 && raw.length <= 60, `${raw.length} chars`);
  assert.notEqual(raw, homeTitle(read('backend/routes/seoShellRoutes.js')));
});
