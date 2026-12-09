// UI Blocks insert real values and the storefront renders them (no "[faq]" text on pages);
// record ids show as a short, searchable "#9F2A1C" everywhere in the panels.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..', '..');
const load = (p) => import(pathToFileURL(path.join(root, p)).href);
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('shortcodes from the editor (with <p>, &quot; and closing tag) are found with their values', async () => {
  const { splitUiBlocks, buildUiBlock, youtubeId } = await load('frontend/src/utils/uiBlockShortcodes.js');
  const html = '<p>Intro</p><p>[youtube url=&quot;https://youtu.be/dQw4w9WgXcQ&quot;][/youtube]</p><p>End</p>';
  const parts = splitUiBlocks(html);
  assert.deepEqual(parts.map((p) => p.type), ['html', 'block', 'html']);
  assert.equal(parts[1].key, 'youtube');
  assert.equal(youtubeId(parts[1].attrs.url), 'dQw4w9WgXcQ');
  assert.equal(buildUiBlock('google-map', { address: 'Johari Bazar, Jaipur', zoom: '' }), '[google-map address="Johari Bazar, Jaipur"][/google-map]');
  // Old ad shortcode still works; unknown blocks are left alone.
  assert.equal(splitUiBlocks('[ads key="AB12CD34"][/ads]')[0].attrs.key, 'AB12CD34');
  assert.equal(splitUiBlocks('<p>[faq][/faq]</p>').length, 1);
  assert.equal(youtubeId('https://example.com/watch?v=x'), '');
});

test('UI blocks API lists only blocks the site renders, defaults carry no sample values', () => {
  const { SUPPORTED_UI_BLOCKS, DEFAULT_UI_BLOCKS } = require('../controllers/blogController');
  assert.deepEqual(SUPPORTED_UI_BLOCKS, ['youtube', 'google-map', 'gallery', 'ads', 'blog-posts']);
  for (const b of DEFAULT_UI_BLOCKS) {
    assert.ok(SUPPORTED_UI_BLOCKS.includes(b.key));
    assert.doesNotMatch(b.markup, /=/, `${b.key} has preset values`);
  }
  assert.match(read('backend/controllers/blogController.js'), /key: \{ \$in: SUPPORTED_UI_BLOCKS \}/);
});

test('product, blog and CMS pages render content through RichContent', () => {
  assert.match(read('frontend/src/components/user/ProductDetail.jsx'), /<RichContent\s+className="pdp-full-html/);
  assert.match(read('frontend/src/components/user/CmsPage.jsx'), /<RichContent className=\{CONTENT_CLASSES\}/);
  assert.match(read('frontend/src/components/shared/ContentWithAds.jsx'), /export \{ default \} from '\.\/RichContent'/);
});

test('short ids: last 6 characters, upper-case; search finds full, short and #short', async () => {
  const { shortId, idMatches } = await load('frontend/src/utils/shortId.js');
  const id = '64b0c1d2e3f4a5b6c79f2a1c';
  assert.equal(shortId(id), '9F2A1C');
  assert.equal(shortId('00000377'), '00000377');
  assert.ok(idMatches(id, '#9f2a1c'));
  assert.ok(idMatches(id, '9F2A'));
  assert.ok(!idMatches(id, 'zzz'));
  const table = read('frontend/src/components/admin/ecommerce/AdminDataTable.jsx');
  assert.match(table, /col\.accessor === 'id'\s*\?\s*<IdChip id=\{row\._id \?\? row\.id\} \/>/);
  assert.match(table, /idMatches\(item\._id \?\? item\.id, searchTerm\)/);
});
