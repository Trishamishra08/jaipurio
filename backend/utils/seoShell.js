// Server-side first paint for crawlers and slow phones.
//
// The storefront is a client-rendered React app: before this, every page answered
// with the same index.html (one generic title, no canonical, an empty <div id="root">),
// so Google and AI crawlers saw 0 H1 and ~8 words on every URL. Here the same values
// the React page sets after it loads (title, description, canonical, JSON-LD, H1, text,
// links) are written into index.html on the server. Everyone gets the same HTML;
// React's createRoot() then replaces the contents of #root on mount.
//
// Only data from the database is used. Nothing here invents copy.

const { smartTitle, cleanDescription, hasMarkupJunk } = require('./seoTitle');

const SITE_NAME = 'Jaipurio';
const DEFAULT_IMAGE = '/jaipurio_banner.png';

const escapeHtml = (s = '') =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const decodeBasic = (s) =>
  s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');

/** Plain text of stored HTML: tags out, entities decoded, spaces collapsed. */
const plainText = (html = '') =>
  decodeBasic(
    String(html || '')
      .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();

/** Paragraphs of stored HTML (block tags become breaks), as plain text. */
const paragraphs = (html = '', maxChars = 6000) => {
  const blocks = decodeBasic(
    String(html || '')
      .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/blockquote)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .split(/\n+/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const out = [];
  let used = 0;
  for (const p of blocks) {
    if (used + p.length > maxChars) break;
    out.push(p);
    used += p.length;
  }
  return out;
};

/** Same rule as frontend utils/seo.js toMetaDescription. */
const toMetaDescription = (text = '', max = 160) => {
  // Stored text with leaked markup/class junk (e.g. `&amp;]:mt-2 list-disc ...`) is cleaned first.
  if (hasMarkupJunk(plainText(text)) || hasMarkupJunk(text)) return cleanDescription(text, max);
  const plain = plainText(text);
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 80 ? cut.lastIndexOf(' ') : cut.length)}…`;
};

/** Same rule as frontend usePageSeo: "| Jaipurio" is added when the title lacks the brand. */
const shortTitle = (t, max = 60) => {
  if (t.length <= max) return t;
  const parts = t.split(/(\s+[|\u2013-]\s+|:\s+)/);
  let out = parts[0];
  for (let i = 1; i + 1 < parts.length && (out + parts[i] + parts[i + 1]).trimEnd().length <= max; i += 2) out += parts[i] + parts[i + 1];
  // A first segment that is very short ("Jaipurio") says too little: cut the whole title at a word.
  if (out.length > max || out.length < 40) out = t.slice(0, max + 1).replace(/\s+\S*$/, '').slice(0, max);
  return out.replace(/[\s|:,&\u2013-]+$/, '');
};
// end shortTitle
// Older name used by some callers and tests: same rule.
const fitTitle = (t, max = 60) => shortTitle(t, max);
const fullTitle = (title) => {
  let t = plainText(title);
  if (!t) return '';
  if (hasMarkupJunk(t)) t = cleanDescription(t, 200);
  if (!t) return '';
  // Brand-first titles ("Jaipurio | ...") keep the shared shortTitle rule.
  if (/^jaipurio\b/i.test(t)) return shortTitle(t);
  // Over 60 (including a name hard-cut at 70): rebuilt from the name's own segments, never mid-word.
  if (t.length > 60) return smartTitle(t, { max: 60, brand: SITE_NAME });
  if (/jaipurio/i.test(t)) return t;
  const withBrand = `${t} | ${SITE_NAME}`;
  return withBrand.length <= 60 ? withBrand : t;
};

const absoluteUrl = (origin, pathOrUrl) => {
  if (!pathOrUrl) return '';
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  return `${origin}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
};

const setTag = (html, re, tag) => (re.test(html) ? html.replace(re, tag) : html.replace('</head>', `    ${tag}\n  </head>`));

/** JSON for a <script> block: "</" can never close the tag early. */
const safeJson = (obj) => JSON.stringify(obj).replace(/</g, '\\u003c');

/**
 * Writes one page's SEO head and first-paint body into the index.html shell.
 * @param {string} shell  the built index.html
 * @param {object} page   { title, description, path, canonical, image, type, jsonLd[], h1, text[], links[{href,text}], noindex }
 * @param {string} origin e.g. https://jaipurio.in
 */
function renderShell(shell, page, origin) {
  if (!shell || !page) return shell;
  let html = shell;
  const title = fullTitle(page.title);
  const description = toMetaDescription(page.description || '');
  const canonical = page.noindex ? '' : page.canonical || absoluteUrl(origin, page.path);
  const image = absoluteUrl(origin, page.image || DEFAULT_IMAGE);

  if (title) {
    html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
    html = setTag(html, /<meta property="og:title"[^>]*>/i, `<meta property="og:title" content="${escapeHtml(title)}" />`);
  }
  if (description) {
    html = setTag(html, /<meta name="description"[^>]*>/i, `<meta name="description" content="${escapeHtml(description)}" />`);
    html = setTag(html, /<meta property="og:description"[^>]*>/i, `<meta property="og:description" content="${escapeHtml(description)}" />`);
  }
  html = setTag(html, /<meta property="og:type"[^>]*>/i, `<meta property="og:type" content="${escapeHtml(page.type || 'website')}" />`);
  html = setTag(html, /<meta property="og:image"[^>]*>/i, `<meta property="og:image" content="${escapeHtml(image)}" />`);

  const extra = [];
  if (canonical) {
    extra.push(`<link rel="canonical" href="${escapeHtml(canonical)}" />`);
    extra.push(`<meta property="og:url" content="${escapeHtml(canonical)}" />`);
  }
  if (page.noindex) extra.push('<meta name="robots" content="noindex, follow" />');
  // data-page-schema: the React app removes these and writes its own on mount (no duplicates).
  for (const block of (page.jsonLd || []).filter(Boolean)) {
    extra.push(`<script type="application/ld+json" data-page-schema="true">${safeJson(block)}</script>`);
  }
  if (extra.length) html = html.replace('</head>', `    ${extra.join('\n    ')}\n  </head>`);

  const body = [];
  if (page.h1) body.push(`<h1>${escapeHtml(plainText(page.h1))}</h1>`);
  for (const p of page.text || []) body.push(`<p>${escapeHtml(p)}</p>`);
  const links = (page.links || []).filter((l) => l && l.href && l.text);
  if (links.length) {
    body.push(`<nav><ul>${links.map((l) => `<li><a href="${escapeHtml(l.href)}">${escapeHtml(plainText(l.text))}</a></li>`).join('')}</ul></nav>`);
  }
  if (body.length) {
    html = html.replace(/<div id="root">\s*<\/div>/i, `<div id="root"><main data-ssr="true">${body.join('')}</main></div>`);
  }
  return html;
}

const GA_HOSTS = new Set(['jaipurio.in', 'www.jaipurio.in']);
/** Same rules as frontend utils/ga4.js: real G- ID, live host only. The app then reuses this script. */
function withGaTag(html, rawId, host) {
  const id = String(rawId || '').trim().toUpperCase();
  if (!/^G-[A-Z0-9]{6,12}$/.test(id) || /^G-X+$/.test(id)) return html;
  if (!GA_HOSTS.has(String(host || '').toLowerCase().split(':')[0])) return html;
  if (html.includes('googletagmanager.com/gtag/js')) return html;
  return html.replace('</head>', `  <script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>\n  </head>`);
}

module.exports = { renderShell, withGaTag, plainText, paragraphs, toMetaDescription, fullTitle, fitTitle, escapeHtml, SITE_NAME };
