// IndexNow (Bing, Yandex, ...): tell search engines that live URLs changed.
// Used by the MCP tool seo_indexnow_submit and, automatically, by services/contentEvents.js.
// Automatic sends happen only on production: NODE_ENV=production AND this process has served
// a request for an indexable host (jaipurio.in). Staging (jaipurio.sakha.cloud, noindex)
// never sees such a request, so it never sends, even when SITE_URL is left at the default.

const crypto = require('crypto');
const { SITE_URL } = require('../utils/siteHost');

const ENDPOINT = 'https://api.indexnow.org/indexnow';
const BATCH_MS = 60_000;
const MAX_URLS = 100;

let sawIndexableTraffic = false;
const queue = new Set();
let timer = null;

/** Called on each storefront request; remembers that this process serves the real site. */
function noteRequest(req, isIndexableRequest) {
  if (!sawIndexableTraffic && isIndexableRequest(req)) sawIndexableTraffic = true;
}

const autoEnabled = () =>
  process.env.NODE_ENV === 'production' && process.env.INDEXNOW_AUTO !== 'false' && sawIndexableTraffic;

async function getKey(createdBy) {
  const { credentialGet, credentialSet } = require('../mcp/store');
  let key = await credentialGet('indexnow_key');
  if (!key && createdBy) {
    key = crypto.randomBytes(16).toString('hex');
    await credentialSet('indexnow_key', key, createdBy);
  }
  return key;
}

/** Sends up to 100 site paths/URLs. Only URLs on SITE_URL's host are sent. */
async function submit(paths, { key, fetchImpl = fetch, siteUrl = SITE_URL } = {}) {
  const host = new URL(siteUrl).host;
  const urlList = [...new Set(paths.map((p) => new URL(p, siteUrl).toString()))]
    .filter((u) => new URL(u).host === host)
    .slice(0, MAX_URLS);
  if (!urlList.length || !key) return { status: 0, accepted: false, urls: 0 };
  const res = await fetchImpl(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host, key, keyLocation: `${siteUrl}/api/indexnow/${key}.txt`, urlList }),
    signal: AbortSignal.timeout(20_000),
  });
  return { status: res.status, accepted: res.status === 200 || res.status === 202, urls: urlList.length };
}

/** Queues paths for the next batch (every 60 s). A no-op off production. */
function queue_(paths) {
  if (!autoEnabled()) return false;
  paths.filter((p) => typeof p === 'string' && p.startsWith('/')).forEach((p) => queue.add(p));
  if (!timer && queue.size) {
    timer = setTimeout(flush, BATCH_MS);
    if (timer.unref) timer.unref();
  }
  return true;
}

async function flush(opts = {}) {
  timer = null;
  const paths = [...queue].slice(0, MAX_URLS);
  paths.forEach((p) => queue.delete(p));
  if (!paths.length) return null;
  if (queue.size) queue_([]); // the rest goes in the next batch
  try {
    const key = opts.key || (await getKey());
    return await submit(paths, { ...opts, key });
  } catch (err) {
    console.warn('IndexNow batch failed:', err.message);
    return null;
  }
}

module.exports = {
  submit,
  getKey,
  queue: queue_,
  flush,
  noteRequest,
  autoEnabled,
  _pending: () => [...queue],
  _reset: () => {
    queue.clear();
    if (timer) clearTimeout(timer);
    timer = null;
    sawIndexableTraffic = false;
  },
};
