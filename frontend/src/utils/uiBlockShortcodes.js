// UI Blocks: shortcodes the admin inserts with the editor's "UI Blocks" button, and that the
// storefront turns into real content (RichContent). Only blocks listed here are offered, so
// nothing is inserted that the site would show as plain "[faq]" text.
export const SUPPORTED_UI_BLOCKS = ['youtube', 'google-map', 'gallery', 'ads', 'blog-posts'];

const KEYS = SUPPORTED_UI_BLOCKS.join('|');
const Q = '(?:"|&quot;|&#34;)';
// Optional <p> around it, optional [/key] after it (with an optional <br> between).
const BLOCK_RE = new RegExp(
  `(?:<p>\\s*)?\\[(${KEYS})((?:\\s+[a-z-]+=${Q}[^"\\]]*?${Q})*)\\s*\\](?:\\s*(?:<br\\s*\\/?>)?\\s*\\[\\/\\1\\])?(?:\\s*<\\/p>)?`,
  'gi'
);
const ATTR_RE = new RegExp(`([a-z-]+)=${Q}([^"\\]]*?)${Q}`, 'gi');

const decode = (s) =>
  String(s)
    .replace(/&quot;|&#34;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');

export const parseAttrs = (raw = '') => {
  const out = {};
  let m;
  ATTR_RE.lastIndex = 0;
  while ((m = ATTR_RE.exec(raw)) !== null) out[m[1].toLowerCase()] = decode(m[2]).trim();
  return out;
};

/** Splits content HTML into [{ type:'html', value } | { type:'block', key, attrs }]. */
export const splitUiBlocks = (html = '') => {
  const src = String(html || '');
  const parts = [];
  let last = 0;
  let m;
  BLOCK_RE.lastIndex = 0;
  while ((m = BLOCK_RE.exec(src)) !== null) {
    if (m.index > last) parts.push({ type: 'html', value: src.slice(last, m.index) });
    parts.push({ type: 'block', key: m[1].toLowerCase(), attrs: parseAttrs(m[2]) });
    last = BLOCK_RE.lastIndex;
  }
  if (last < src.length) parts.push({ type: 'html', value: src.slice(last) });
  return parts;
};

/** Builds the shortcode text for the editor from the values the admin entered. */
export const buildUiBlock = (key, attrs = {}) => {
  const clean = (v) => String(v ?? '').replace(/["[\]]/g, '').trim();
  const body = Object.entries(attrs)
    .filter(([, v]) => clean(v) !== '')
    .map(([k, v]) => ` ${k}="${clean(v)}"`)
    .join('');
  return `[${key}${body}][/${key}]`;
};

/** YouTube video id from a watch / youtu.be / shorts / embed link, or '' when it is not one. */
export const youtubeId = (url = '') => {
  const s = String(url).trim();
  const m =
    s.match(/youtu\.be\/([A-Za-z0-9_-]{11})/) ||
    s.match(/[?&]v=([A-Za-z0-9_-]{11})/) ||
    s.match(/youtube(?:-nocookie)?\.com\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})/);
  return m ? m[1] : '';
};
