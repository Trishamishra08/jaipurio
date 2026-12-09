const Affiliate = require('../models/affiliateModel');

/**
 * The Approved affiliate a referral code belongs to, or null.
 * Case-insensitive exact match; an affiliate's previous codes (changed by an admin
 * after the link was shared) still count. Used by checkout's "Referral code" box
 * and by order creation, so both apply the same rule.
 */
async function findApprovedAffiliateByCode(code) {
  const clean = String(code || '').trim();
  if (!clean || clean.length > 60) return null;
  // Escaped: the code comes from a URL or a text box; ( or [ must not break the lookup.
  const exact = new RegExp('^' + clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i');
  return (
    (await Affiliate.findOne({ referralCode: { $regex: exact }, status: 'Approved' })) ||
    (await Affiliate.findOne({ previousCodes: { $regex: exact }, status: 'Approved' }))
  );
}

/** An affiliate never earns commission on their own orders. */
const isOwnAffiliate = (affiliate, userId) =>
  Boolean(affiliate?.user && userId && String(affiliate.user) === String(userId));

module.exports = { findApprovedAffiliateByCode, isOwnAffiliate };
