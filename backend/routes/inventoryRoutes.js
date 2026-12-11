const express = require('express');
const router = express.Router();
const { updateStock, listInventory } = require('../controllers/inventoryController');
const { protect, authorize } = require('../middlewares/authMiddleware');

// Admin and sellers only: a signed-in customer must never read or change stock.
router.get('/', protect, authorize('admin', 'vendor'), listInventory);
router.put('/:productId', protect, authorize('admin', 'vendor'), updateStock);

module.exports = router;
