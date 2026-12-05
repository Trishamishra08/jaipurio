const express = require('express');
const router = express.Router();
const { lockLiveSlug } = require('../utils/liveProduct');
const {
  getProducts,
  getProductCategories,
  resolveCategorySlug,
  getTopRatedProducts,
  getOfferTiles,
  getProductById,
  getRelatedProducts,
  createProduct,
  getVendorProducts,
  getAdminProducts,
  updateProductStatus,
  submitProduct,
  updateProduct,
  deleteProduct,
  duplicateProduct
} = require('../controllers/productController');
const { protect, authorize, optionalProtect } = require('../middlewares/authMiddleware');
const { cachePublic } = require('../utils/cache');

router.get('/', cachePublic('products', 45), getProducts);
router.get('/categories', cachePublic('product-categories', 300), getProductCategories);
router.get('/categories/resolve/:id', cachePublic('category-resolve', 300), resolveCategorySlug);
router.get('/top-rated', getTopRatedProducts);
router.get('/offers', cachePublic('product-offers', 120), getOfferTiles);
router.get('/vendor', protect, authorize('vendor'), getVendorProducts);
router.get('/admin', protect, authorize('admin'), getAdminProducts);
// Changes: admin, or the vendor who owns the product (checked again in the controller). Customers 403.
const sellerOrAdmin = authorize('admin', 'vendor');
router.post('/', protect, sellerOrAdmin, createProduct);
router.put('/:id/status', protect, authorize('admin'), updateProductStatus);
router.put('/:id/submit', protect, sellerOrAdmin, submitProduct);
router.post('/:id/duplicate', protect, sellerOrAdmin, duplicateProduct);
router.get('/:id/related', cachePublic('product-related', 60), getRelatedProducts);
router.get('/:id', optionalProtect, getProductById);
router.put('/:id', protect, sellerOrAdmin, lockLiveSlug(), updateProduct);
router.delete('/:id', protect, sellerOrAdmin, deleteProduct);

module.exports = router;
