const express = require('express');
const { createAdminCrudRouter } = require('../utils/crudFactory');
const Affiliate = require('../models/affiliateModel');
const { protect, authorize, requirePermission } = require('../middlewares/authMiddleware');
const {
  checkReferralCode,
  applyAffiliate,
  getMyAffiliate,
  updateMyAffiliate,
  getAffiliateEarnings,
  requestAffiliatePayout,
  listAffiliatePayouts,
  advanceAffiliatePayout,
  updateAffiliateReferral,
} = require('../controllers/affiliateController');

const router = express.Router();

// Customer self-service — any logged-in customer, not admin-only.
// Checkout's referral box. Login required (nobody can probe codes anonymously); the
// global per-IP limit in index.js applies too.
router.get('/check-code', protect, checkReferralCode);
router.post('/apply', protect, applyAffiliate);
router.get('/me', protect, getMyAffiliate);
router.put('/me', protect, updateMyAffiliate);
router.get('/earnings', protect, getAffiliateEarnings);
router.post('/payouts/request', protect, requestAffiliatePayout);

// Admin payout management — gated by the Phase 1 permission layer.
router.get('/payouts', protect, authorize('admin'), requirePermission('manage_affiliates'), listAffiliatePayouts);
router.put('/payouts/:id/advance', protect, authorize('admin'), requirePermission('manage_affiliates'), advanceAffiliatePayout);

// Admin: change an affiliate's referral code / commission (validated; old code keeps working).
router.patch('/:id/referral', protect, authorize('admin'), requirePermission('manage_affiliates'), updateAffiliateReferral);

// Existing admin CRUD (list/approve/reject applications) — unchanged.
router.use('/', createAdminCrudRouter(Affiliate, {
  searchFields: ['name', 'email'],
  // Tell the customer when their application is approved or rejected.
  afterUpdate: async (doc, previous) => {
    if (!doc.user || !previous || doc.status === previous.status) return;
    if (['Approved', 'Rejected'].includes(doc.status)) {
      require('../services/notify').notify({
        event: 'affiliate.status',
        to: { userId: doc.user },
        data: { status: doc.status },
        overrides: doc.status === 'Approved' ? { type: 'success' } : { type: 'warning' },
        relatedId: doc._id,
        relatedModel: 'Affiliate',
      });
    }
  },
}));

module.exports = router;
