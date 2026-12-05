// Owner, 5 Dec 2026: blog posts must not carry links to the owner's other sites (a
// cross-site link scheme is a penalty risk). Removes every whole <p> or <li> element that
// holds an <a> pointing at one of those domains; everything else stays byte-identical.

const NETWORK_DOMAINS = [
  'govindam.co.in',
  'govindamretreat.in',
  'traveltaxi.in',
  'newsheadlinealert.com',
  'vrajera.com',
  'panditpoojabooking.com',
  'geotagseotool.com',
];

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NETWORK_HREF = new RegExp(
  `<a\\b[^>]*\\bhref\\s*=\\s*["']?\\s*(?:https?:)?//(?:www\\.)?(?:${NETWORK_DOMAINS.map(esc).join('|')})(?=[/:?#"'\\s>]|$)`,
  'i'
);
// Innermost element only: no nested opening tag of the same name inside the match.
const LI = /<li\b[^>]*>(?:(?!<li\b|<\/li>)[\s\S])*<\/li>/gi;
const P = /<p\b[^>]*>(?:(?!<p\b|<\/p>)[\s\S])*<\/p>/gi;

const hasNetworkLink = (html) => NETWORK_HREF.test(String(html || ''));

function stripNetworkLinks(html) {
  if (typeof html !== 'string' || !hasNetworkLink(html)) return html;
  return html.replace(LI, (m) => (NETWORK_HREF.test(m) ? '' : m)).replace(P, (m) => (NETWORK_HREF.test(m) ? '' : m));
}

/** Same object with content/description/excerpt cleaned (plain objects; returns a copy). */
function cleanBlog(b) {
  if (!b || typeof b !== 'object') return b;
  const out = { ...b };
  for (const k of ['content', 'description', 'excerpt']) {
    if (typeof out[k] === 'string') out[k] = stripNetworkLinks(out[k]);
  }
  return out;
}

module.exports = { NETWORK_DOMAINS, stripNetworkLinks, hasNetworkLink, cleanBlog };
