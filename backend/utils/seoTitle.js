// Meta titles and descriptions that are never cut in the middle of a word.
//
// Before this, product meta titles were the product name hard-cut at 70 characters
// (seoFields.js), and some metaDescription values carried leaked HTML/class text such as
// `&amp;]:mt-2 list-disc space-y-2 pl-8"&gt;`. Only text already in the record is used;
// nothing here adds words.

const BRAND = 'Jaipurio';

// Entities seen in stored text. Anything else numeric is decoded by code point.
const NAMED = { nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…' };

const decodeEntities = (s) =>
  String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : ' ';
    }
    const v = NAMED[e.toLowerCase()];
    return v === undefined ? m : v;
  });

/** True when text holds tags, entities or leaked class/attribute text. */
const hasMarkupJunk = (text = '') =>
  /<\/?[a-z!][^>]*>|&(?:#\d+|#x[0-9a-f]+|[a-z]{2,8});|\]:[^\s]|\b(?:class|style|data-[\w-]+)\s*=|["']\s*>/i.test(String(text || ''));

/** Plain text: tags, entities and class-like junk removed, spaces collapsed. */
const stripMarkup = (text = '') => {
  let s = String(text || '');
  // Entities can be nested (&amp;lt;): decode until stable, at most 3 times.
  for (let i = 0; i < 3 && /&(?:#\d+|#x[0-9a-f]+|[a-z]{2,8});/i.test(s); i += 1) s = decodeEntities(s);
  s = s
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6])\b[^>]*>/gi, ' ')
    .replace(/<\/?[a-z!][^>]*>/gi, ' ')
    // Leaked start of a tag: `...]:mt-2 list-disc space-y-2 pl-8">` (Tailwind arbitrary variant, then utilities, then `">`).
    .replace(/[^\s"'<>]*\]:[^\s"'<>]*(?:\s+[\w:[\]\-/.%&>*]+){0,12}?\s*["']?\s*>/g, ' ')
    .replace(/\b(?:class|style|id|data-[\w-]+)\s*=\s*(?:"[^"]*"|'[^']*')/gi, ' ')
    .replace(/\b(?:class|style)\s*=\s*\S*/gi, ' ')
    .replace(/["']\s*>/g, ' ');
  return s.replace(/\s+/g, ' ').trim();
};

const TRAIL_PUNCT = /[\s|:;,&–—-]+$/;
const TRAIL_WORDS = /\s+(and|with|on|of|in|for|to|the|&|by|a|an|at)$/i;

/** Longest run of whole words that fits `max`, without a dangling bracket, "and", "with"... */
const wordCut = (text, max) => {
  const words = String(text).trim().split(/\s+/);
  let t = '';
  for (const w of words) {
    const next = t ? `${t} ${w}` : w;
    if (next.length <= max) t = next;
    else break;
  }
  if (!t) t = String(text).slice(0, max); // one word longer than max: nothing else to do
  if ((t.match(/\(/g) || []).length > (t.match(/\)/g) || []).length) t = t.slice(0, t.lastIndexOf('(')).trim();
  t = t.replace(/[-\s]+Buy$/i, '');
  for (let i = 0; i < 3 && TRAIL_WORDS.test(t); i += 1) t = t.replace(TRAIL_WORDS, '');
  return t.replace(TRAIL_PUNCT, '');
};

/**
 * Meta title of at most `max` characters (default 60), built from the name's own
 * `|` segments: main noun first, extra segments added while they fit, " | Brand" only
 * if it fits, "Best" dropped. Never cut mid-word. `used` (a Set) keeps titles unique.
 */
function smartTitle(name, opts = {}) {
  const max = opts.max || 60;
  const brand = opts.brand === undefined ? BRAND : opts.brand;
  const used = opts.used instanceof Set ? opts.used : null;
  const min = Math.max(max - 10, 1);
  const sfx = brand ? ` | ${brand}` : '';

  let src = stripMarkup(name).replace(/\bThe Best\b\s*/gi, '').replace(/\bBest\b\s*/gi, '').replace(/\s+/g, ' ').trim();
  if (!src) return '';
  const segs = src
    .split(/\s*\|\s*/)
    .map((s) => s.trim())
    .filter((s) => s && s.toLowerCase() !== String(brand).toLowerCase());
  if (!segs.length) return brand || '';
  const first = segs[0];
  const rest = segs.slice(1, 11);

  const cands = [];
  if (first.length > max) {
    const t = wordCut(first, max);
    if (t.length + sfx.length <= max && sfx) cands.push(t + sfx);
    cands.push(t);
  } else {
    const combos = [];
    for (let mask = 0; mask < 1 << rest.length; mask += 1) {
      const picked = rest.filter((_, i) => mask & (1 << i));
      for (const withBrand of sfx ? [false, true] : [false]) {
        const t = [first, ...picked].join(' | ') + (withBrand ? sfx : '');
        if (t.length <= max) combos.push({ t, n: picked.length, b: withBrand });
      }
    }
    // 50+ chars first, then longest, then more name segments, then brand.
    combos.sort((a, b) => (b.t.length >= min) - (a.t.length >= min) || b.t.length - a.t.length || b.n - a.n || Number(b.b) - Number(a.b));
    const good = combos.filter((c) => c.t.length >= min).map((c) => c.t);
    // A following segment cut at a word, so the title reaches the 50-60 range.
    const extra = [];
    for (const seg of rest) {
      const words = seg.split(' ');
      for (let n = words.length; n > 0; n -= 1) {
        const frag = wordCut(words.slice(0, n).join(' '), max);
        const t = `${first} | ${frag}`;
        if (frag && t.length >= min && t.length <= max) {
          extra.push(t);
          break;
        }
      }
    }
    extra.sort((a, b) => b.length - a.length);
    cands.push(...good, ...extra, ...combos.filter((c) => c.t.length < min).map((c) => c.t));
  }
  if (!cands.length) cands.push(wordCut(first, max));
  const pick = used ? cands.find((c) => !used.has(c)) || cands[cands.length - 1] : cands[0];
  if (used) used.add(pick);
  return pick;
}

/** Meta description: markup and class-like junk removed, cut at a word (or sentence) to `max` (default 160). */
function cleanDescription(text, max = 160) {
  const s = stripMarkup(text);
  if (s.length <= max) return s;
  const head = s.slice(0, max + 1);
  // Prefer a sentence end that leaves a reasonably full description.
  const sentence = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '));
  if (sentence >= Math.floor(max * 0.6)) return head.slice(0, sentence + 1);
  const space = head.lastIndexOf(' ');
  const cut = space > Math.floor(max * 0.5) ? head.slice(0, space) : s.slice(0, max);
  return cut.replace(/[\s|:;,&–—-]+$/, '');
}

/** A stored title that is too long for a title tag, or carries markup. */
const needsTitleFix = (title = '', max = 60) => {
  const t = String(title || '');
  return t.length > max || hasMarkupJunk(t);
};

module.exports = { smartTitle, cleanDescription, stripMarkup, hasMarkupJunk, needsTitleFix, decodeEntities, BRAND };
