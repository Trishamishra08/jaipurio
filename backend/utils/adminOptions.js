const Settings = require('../models/settingsModel');

/**
 * Admin → Settings options that change behaviour (stored in settings.adminOptions), read with a
 * 60-second memory cache so emails and sign-ups never wait on the database for them.
 */
let cache = { at: 0, value: {} };

const getAdminOptions = async () => {
  if (Date.now() - cache.at < 60_000) return cache.value;
  try {
    const s = await Settings.findOne({}).select('adminOptions').lean();
    cache = { at: Date.now(), value: (s && s.adminOptions) || {} };
  } catch {
    cache = { at: Date.now(), value: cache.value || {} };
  }
  return cache.value;
};

const forgetAdminOptions = () => { cache = { at: 0, value: {} }; };

/** Email rules → "Blocked email domains": e.g. "mailinator.com, tempmail.com". */
const isBlockedEmailDomain = async (email) => {
  const domain = String(email || '').split('@')[1]?.trim().toLowerCase();
  if (!domain) return false;
  const opts = await getAdminOptions();
  const list = String(opts.emailBlockedDomains || '')
    .split(/[\s,;]+/)
    .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
  return list.some((d) => domain === d || domain.endsWith(`.${d}`));
};

module.exports = { getAdminOptions, forgetAdminOptions, isBlockedEmailDomain };
