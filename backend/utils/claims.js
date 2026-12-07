// Claims the owner said are not true for Jaipurio (2 Dec 2026, Owner's Work #88 #89 #593
// #719 #723 #725). Same list as frontend/src/utils/claims.js (tests/claims.test.js keeps
// them equal). Used by the server HTML (seo-shell) so raw HTML and the page agree.
const CLAIM_PATTERNS = [
  /3,?847/,
  /\b4\.9\s*(\/|out of)\s*5/i,
  /15,?000\s*\+?\s*(happy\s+)?(famil|customer)/i,
  /\b25\s*\+?\s*years/i,
  /lifetime\s+(guarantee|warranty)/i,
  /price[-\s]match/i,
  /artisan\s+certified/i,
  /24\s*[-–]\s*48\s*h(ou)?rs?/i,
  /transit\s+damage\s+guarantee/i,
  /\b93\s*%/,
  /10,?000\s*\+/,
  /free\s+shipping/i,
  /30[-\s]day/i,
  /satisfaction\s+guarantee/i,
  /money[-\s]back/i,
];

const textOf = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
const hasClaim = (text) => CLAIM_PATTERNS.some((re) => re.test(textOf(text)));

const stripClaimsHtml = (html) =>
  html
    ? String(html).replace(/<(h[1-6]|p|li|tr|figcaption|blockquote)\b[^>]*>[\s\S]*?<\/\1>/gi, (block) => (hasClaim(block) ? '' : block))
    : html;

const stripClaimsText = (text) =>
  text
    ? String(text)
        .split(/(?<=[.!?])\s+/)
        .filter((s) => !hasClaim(s))
        .join(' ')
        .trim()
    : text;

module.exports = { CLAIM_PATTERNS, hasClaim, stripClaimsHtml, stripClaimsText };
