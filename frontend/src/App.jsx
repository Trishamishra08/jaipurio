import React, { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Outlet, Navigate, Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ShopProvider } from './context/ShopContext';
import AdsenseInjector from './components/shared/AdsenseInjector';
import Ga4Tracker from './components/tracking/Ga4Tracker';
import MetaPixelTracker from './components/tracking/MetaPixelTracker';
import CookieConsent from './components/tracking/CookieConsent';
import OfflineBar from './components/shared/OfflineBar';

import { SplashGate, needsLogin } from './components/shared/SplashPage';
import { isLegalPath } from './utils/legalPages';
import { ArrowLeft } from 'lucide-react';
import Navbar from './components/user/Navbar';
import ScrollToTop from './components/user/ScrollToTop';
// The "Get the Jaipurio app" popup (NewsletterPopup) is switched off: Play Store review
// rejected it as an interstitial covering the site, including the Privacy Policy.
import Home from './components/user/Home';
import Shop from './components/user/Shop';
import ProductDetail from './components/user/ProductDetail';
import VendorPublicStore from './components/user/VendorPublicStore';
import Checkout from './components/user/Checkout';
import StandaloneCheckout from './components/user/StandaloneCheckout';
import UserOrders from './components/user/UserOrders';
import Wishlist from './components/user/Wishlist';
import Affiliate from './components/user/Affiliate';
import MyReviews from './components/user/MyReviews';
import Profile from './components/user/Profile';
import CartDrawer from './components/user/CartDrawer';
import Footer from './components/user/Footer';
import BottomNavigation from './components/user/BottomNavigation';
import BlogSection from './components/user/BlogSection';
import BlogDetail from './components/user/BlogDetail';
import Auth from './components/user/Auth';
import Register from './components/user/Register';

const VendorLayout = lazy(() => import('./components/vendor/VendorLayout'));
const VendorAuthGuard = lazy(() => import('./components/vendor/VendorAuthGuard'));
const VendorLogin = lazy(() => import('./components/vendor/VendorLogin'));
const VendorRegister = lazy(() => import('./components/vendor/VendorRegister'));
const VendorHome = lazy(() => import('./components/vendor/VendorHome'));
const VendorProducts = lazy(() => import('./components/vendor/VendorProducts'));
const VendorAddProduct = lazy(() => import('./components/vendor/VendorAddProduct'));
const VendorInventory = lazy(() => import('./components/vendor/VendorInventory'));
const VendorOrders = lazy(() => import('./components/vendor/VendorOrders'));
const VendorIncompleteOrders = lazy(() => import('./components/vendor/VendorIncompleteOrders'));
const VendorShipments = lazy(() => import('./components/vendor/VendorShipments'));
const VendorReturns = lazy(() => import('./components/vendor/VendorReturns'));
const VendorLogistics = lazy(() => import('./components/vendor/VendorLogistics'));
const VendorEarnings = lazy(() => import('./components/vendor/VendorEarnings'));
const VendorPayouts = lazy(() => import('./components/vendor/VendorPayouts'));
const VendorCoupons = lazy(() => import('./components/vendor/VendorCoupons'));
const VendorReviews = lazy(() => import('./components/vendor/VendorReviews'));
const VendorNotifications = lazy(() => import('./components/vendor/VendorNotifications'));
const OrderInvoice = lazy(() => import('./components/shared/OrderInvoice'));
const Notifications = lazy(() => import('./components/user/Notifications'));
const VendorAnalytics = lazy(() => import('./components/vendor/VendorAnalytics'));
const VendorSupport = lazy(() => import('./components/vendor/VendorSupport'));
const VendorStorefront = lazy(() => import('./components/vendor/VendorStorefront'));
const VendorSettings = lazy(() => import('./components/vendor/VendorSettings'));
const AdminEcommerceReports = lazy(() => import('./components/admin/ecommerce/AdminEcommerceReports'));
const AdminEcommerceOrders = lazy(() => import('./components/admin/ecommerce/AdminEcommerceOrders'));
const AdminEcommerceOrderEdit = lazy(() => import('./components/admin/ecommerce/AdminEcommerceOrderEdit'));
const AdminEcommerceIncompleteOrders = lazy(() => import('./components/admin/ecommerce/AdminEcommerceIncompleteOrders'));
const AdminEcommerceOrderReturns = lazy(() => import('./components/admin/ecommerce/AdminEcommerceOrderReturns'));
const AdminEcommerceShipments = lazy(() => import('./components/admin/ecommerce/AdminEcommerceShipments'));
const AdminEcommerceInvoices = lazy(() => import('./components/admin/ecommerce/AdminEcommerceInvoices'));
const AdminEcommerceProducts = lazy(() => import('./components/admin/ecommerce/AdminEcommerceProducts'));
const AdminOrderApproval = lazy(() => import('./components/admin/ecommerce/AdminOrderApproval'));
const VendorOrderApproval = lazy(() => import('./components/vendor/VendorOrderApproval'));
const AdminEcommerceProductEdit = lazy(() => import('./components/admin/ecommerce/AdminEcommerceProductEdit'));
// A fresh form per product: without the key, going from one product (or from an edit page)
// to another kept the previous product's fields on screen, so "Create" opened pre-filled.
const FreshProductEdit = () => {
  const { id } = useParams();
  return <AdminEcommerceProductEdit key={id} />;
};
const AdminEcommerceProductPrices = lazy(() => import('./components/admin/ecommerce/AdminEcommerceProductPrices'));
const AdminEcommerceProductInventory = lazy(() => import('./components/admin/ecommerce/AdminEcommerceProductInventory'));
const AdminEcommerceProductCategories = lazy(() => import('./components/admin/ecommerce/AdminEcommerceProductCategories'));
const AdminEcommerceProductTags = lazy(() => import('./components/admin/ecommerce/AdminEcommerceProductTags'));
const AdminEcommerceProductTagEdit = lazy(() => import('./components/admin/ecommerce/AdminEcommerceProductTagEdit'));
const AdminEcommerceProductAttributeSets = lazy(() => import('./components/admin/ecommerce/AdminEcommerceProductAttributeSets'));
const AdminEcommerceProductAttributeSetEdit = lazy(() => import('./components/admin/ecommerce/AdminEcommerceProductAttributeSetEdit'));
const AdminEcommerceProductOptions = lazy(() => import('./components/admin/ecommerce/AdminEcommerceProductOptions'));
const AdminEcommerceProductOptionEdit = lazy(() => import('./components/admin/ecommerce/AdminEcommerceProductOptionEdit'));
const AdminEcommerceProductCollections = lazy(() => import('./components/admin/ecommerce/AdminEcommerceProductCollections'));
const AdminEcommerceProductCollectionEdit = lazy(() => import('./components/admin/ecommerce/AdminEcommerceProductCollectionEdit'));
const AdminEcommerceProductLabels = lazy(() => import('./components/admin/ecommerce/AdminEcommerceProductLabels'));
const AdminEcommerceProductLabelEdit = lazy(() => import('./components/admin/ecommerce/AdminEcommerceProductLabelEdit'));
const AdminEcommerceBrands = lazy(() => import('./components/admin/ecommerce/AdminEcommerceBrands'));
const AdminEcommerceBrandEdit = lazy(() => import('./components/admin/ecommerce/AdminEcommerceBrandEdit'));
const AdminEcommerceReviews = lazy(() => import('./components/admin/ecommerce/AdminEcommerceReviews'));
const AdminEcommerceReviewCreate = lazy(() => import('./components/admin/ecommerce/AdminEcommerceReviewCreate'));
const AdminEcommerceFlashSales = lazy(() => import('./components/admin/ecommerce/AdminEcommerceFlashSales'));
const AdminEcommerceFlashSaleEdit = lazy(() => import('./components/admin/ecommerce/AdminEcommerceFlashSaleEdit'));
const AdminEcommerceDiscounts = lazy(() => import('./components/admin/ecommerce/AdminEcommerceDiscounts'));
const AdminEcommerceDiscountEdit = lazy(() => import('./components/admin/ecommerce/AdminEcommerceDiscountEdit'));
const AdminEcommerceCustomers = lazy(() => import('./components/admin/ecommerce/AdminEcommerceCustomers'));
const AdminEcommerceCustomerEdit = lazy(() => import('./components/admin/ecommerce/AdminEcommerceCustomerEdit'));
const AdminEcommerceSpecificationGroups = lazy(() => import('./components/admin/ecommerce/AdminEcommerceSpecificationGroups'));
const AdminEcommerceSpecificationGroupEdit = lazy(() => import('./components/admin/ecommerce/AdminEcommerceSpecificationGroupEdit'));
const AdminEcommerceSpecificationAttributes = lazy(() => import('./components/admin/ecommerce/AdminEcommerceSpecificationAttributes'));
const AdminEcommerceSpecificationAttributeEdit = lazy(() => import('./components/admin/ecommerce/AdminEcommerceSpecificationAttributeEdit'));
const AdminEcommerceSpecificationTables = lazy(() => import('./components/admin/ecommerce/AdminEcommerceSpecificationTables'));
const AdminEcommerceSpecificationTableEdit = lazy(() => import('./components/admin/ecommerce/AdminEcommerceSpecificationTableEdit'));
const AdminMarketplaceReports = lazy(() => import('./components/admin/marketplace/AdminMarketplaceReports'));
const AdminMarketplaceStores = lazy(() => import('./components/admin/marketplace/AdminMarketplaceStores'));
const AdminMarketplaceStoreEdit = lazy(() => import('./components/admin/marketplace/AdminMarketplaceStoreEdit'));
const AdminMarketplaceWithdrawals = lazy(() => import('./components/admin/marketplace/AdminMarketplaceWithdrawals'));
const AdminMarketplaceWithdrawalEdit = lazy(() => import('./components/admin/marketplace/AdminMarketplaceWithdrawalEdit'));
const AdminPages = lazy(() => import('./components/admin/AdminPages'));
const AdminPageEdit = lazy(() => import('./components/admin/AdminPageEdit'));
const AdminBlogs = lazy(() => import('./components/admin/AdminBlogs'));
const AdminBlogEdit = lazy(() => import('./components/admin/AdminBlogEdit'));
const AdminBlogCategories = lazy(() => import('./components/admin/AdminBlogCategories'));
const AdminRoutes = lazy(() => import('./components/admin/AdminRoutes'));
const AdminAuthGuard = lazy(() => import('./components/admin/AdminAuthGuard'));
const AdminLogin = lazy(() => import('./components/admin/AdminLogin'));
import CmsPage from './components/user/CmsPage';
import { DEFAULT_PRIVACY_POLICY } from './data/privacyPolicy';
import CityPage, { ShipsToIndex } from './components/user/CityPage';
import ContactPage from './components/user/ContactPage';
import { BrandRedirect, CartRedirect, CategoryToCanonical } from './components/user/LegacyRedirects';
import { sendReferralToPlayStore } from './utils/appLinks';
import CategoryPage from './components/user/CategoryPage';

import { captureReferralFromUrl } from './utils/referralTracking';
import PushBootstrap from './components/shared/PushBootstrap';
import PushToast from './components/shared/PushToast';
import NotFound from './components/user/NotFound';
import { useAffiliateSettings } from './utils/useAffiliateSettings';

/**
 * Takes away the app start screen (#boot-splash in index.html). It sits inside the
 * Suspense boundary, so its effect runs only once the first page, including a lazily
 * loaded seller/admin screen, is really on screen: no blank screen in between.
 */
const BootScreenDone = () => {
  React.useEffect(() => {
    document.getElementById('boot-splash')?.remove();
  }, []);
  return null;
};

const ReferralTracker = () => {
  const location = useLocation();
  const { paramName } = useAffiliateSettings(); // referral link parameter chosen in the admin
  React.useEffect(() => {
    captureReferralFromUrl(paramName);
    // On an Android phone outside the app, a referral link opens the app on Play Store.
    const q = new URLSearchParams(location.search);
    const code = q.get('ref') || q.get('referral') || (paramName && q.get(paramName));
    if (code) sendReferralToPlayStore(code);
  }, [location, paramName]);
  return null;
};

/** "/" is the home page. The app sends a signed-out visitor to login first. */
const RootRoute = () => (needsLogin() ? <Navigate to="/login" replace /> : <Home />);

/** Slim top bar for Terms/Privacy: back (or home when opened in a new window) and the logo. */
const LegalTopBar = () => {
  const navigate = useNavigate();
  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate('/'));
  return (
    <div className="sticky top-0 z-50 bg-white border-b border-[#E8E2D9]">
      <div className="site-container flex items-center gap-3 py-2.5">
        <button type="button" onClick={goBack} className="p-1 -ml-1 text-[#6F241D]" aria-label="Back">
          <ArrowLeft size={20} />
        </button>
        <Link to="/" aria-label="Jaipurio home">
          <img src="/jaipurio_logo_trim.png" alt="Jaipurio" className="h-8 w-auto object-contain" />
        </Link>
      </div>
    </div>
  );
};

const PublicLayout = () => {
  const { pathname } = useLocation();
  const showFooter = pathname === '/';
  const legal = isLegalPath(pathname);

  return (
    <div className="flex flex-col min-h-screen font-body bg-white">
      {legal ? <LegalTopBar /> : <Navbar />}
      <CartDrawer />
      <main className="flex-1">
        <Outlet />
      </main>
      {showFooter && <Footer />}
      {!legal && <BottomNavigation />}
    </div>
  );
};

const AuthLayout = () => {
  return (
    <div className="min-h-screen font-body bg-[#F8E6E4]">
      <Outlet />
    </div>
  );
};

function App() {
  return (
    <ShopProvider>
      <AdsenseInjector />
      <Router>
        <ScrollToTop />
        <Ga4Tracker />
        <MetaPixelTracker />
        <CookieConsent />
        <OfflineBar />
        <ReferralTracker />
        <PushBootstrap />
        <PushToast />
        <SplashGate />
        {/* Admin and vendor screens load as separate files, only when opened, so the
            storefront does not download them (mobile LCP). */}
        <Suspense fallback={null}>
        <Routes>
          {/* The home page lives at "/". Website and app play the camel splash over it once per visit
              (SplashGate); /home is the old address and goes to "/". */}
          <Route path="/home" element={<Navigate to="/" replace />} />

          <Route element={<AuthLayout />}>
            <Route path="/login" element={<Auth />} />
            <Route path="/register" element={<Register />} />
          </Route>

          {/* Printable invoice of the customer's own order (outside the shop layout so it prints clean) */}
          <Route path="/orders/:orderId/invoice" element={<OrderInvoice />} />

          {/* Standalone Recovered Checkout Route */}
          <Route path="/checkout/:token" element={<StandaloneCheckout />} />

          {/* Main app after login */}
          <Route element={<PublicLayout />}>
            <Route path="/" element={<RootRoute />} />
            <Route path="/shop" element={<Shop />} />
            <Route path="/shop/:slug" element={<CityPage />} />
            <Route path="/ships-to" element={<ShipsToIndex />} />
            <Route path="/blog" element={<BlogSection />} />
            <Route path="/blogs" element={<Navigate to="/blog" replace />} />
            <Route path="/journal" element={<Navigate to="/blog" replace />} />
            <Route path="/blog/:id" element={<BlogDetail />} />
            <Route path="/journal/:id" element={<BlogDetail />} />
            <Route path="/product/:id" element={<ProductDetail />} />
            <Route path="/products/:id" element={<ProductDetail />} />
            <Route path="/vendors" element={<Navigate to="/vendor" replace />} />
            <Route path="/store/:id" element={<VendorPublicStore />} />
            <Route path="/checkout" element={<Checkout />} />
            <Route path="/orders" element={<UserOrders />} />
            <Route path="/wishlist" element={<Wishlist />} />
            <Route path="/affiliate" element={<Affiliate />} />
            <Route path="/reviews" element={<MyReviews />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/location" element={<Navigate to="/" replace />} />
            {/* Content pages (Admin → Pages) and the old jaipurio.in URLs, kept working */}
            <Route path="/about" element={<CmsPage slug="about-us" />} />
            <Route path="/contact" element={<ContactPage />} />
            <Route path="/privacy-policy" element={<CmsPage slug="privacy-policy" defaultPage={DEFAULT_PRIVACY_POLICY} />} />
            <Route path="/return-policy" element={<CmsPage slug="refund-policy" />} />
            <Route path="/product-categories/:slug" element={<CategoryPage />} />
            <Route path="/category/:slug" element={<CategoryToCanonical />} />
            <Route path="/brands/:slug" element={<BrandRedirect />} />
            <Route path="/brand/:slug" element={<BrandRedirect />} />
            <Route path="/orders/tracking" element={<Navigate to="/orders" replace />} />
            <Route path="/customer/overview" element={<Navigate to="/profile" replace />} />
            <Route path="/customer/*" element={<Navigate to="/profile" replace />} />
            <Route path="/products" element={<Navigate to="/shop" replace />} />
            <Route path="/compare" element={<Navigate to="/shop" replace />} />
            <Route path="/cart" element={<CartRedirect />} />
            {/* Any other single-segment URL: a page from Admin → Pages (/our-story, /faqs, …), else home */}
            <Route path="/:slug" element={<CmsPage />} />
            {/* The customer's real notifications (it was a fixed "No unread notifications" text while the bell counted 2) */}
            <Route path="/notifications" element={<Notifications />} />
          </Route>

          <Route path="/vendor/login" element={<VendorLogin />} />
          <Route path="/vendor/register" element={<VendorRegister />} />
          <Route element={<VendorAuthGuard />}>
            <Route path="/vendor/orders/:orderId/invoice" element={<OrderInvoice />} />
            <Route path="/vendor" element={<VendorLayout />}>
              <Route index element={<VendorHome />} />
              <Route path="dashboard" element={<VendorHome />} />
              <Route path="products" element={<VendorProducts />} />
              <Route path="add-product" element={<VendorAddProduct />} />
              <Route path="inventory" element={<VendorInventory />} />
              <Route path="order-approval" element={<VendorOrderApproval />} />
              <Route path="orders" element={<VendorOrders />} />
              <Route path="incomplete-orders" element={<VendorIncompleteOrders />} />
              <Route path="shipments" element={<VendorShipments />} />
              <Route path="returns" element={<VendorReturns />} />
              <Route path="logistics" element={<VendorLogistics />} />
              <Route path="earnings" element={<VendorEarnings />} />
              <Route path="payouts" element={<VendorPayouts />} />
              <Route path="coupons" element={<VendorCoupons />} />
              <Route path="reviews" element={<VendorReviews />} />
              <Route path="notifications" element={<VendorNotifications />} />
              <Route path="analytics" element={<VendorAnalytics />} />
              <Route path="support" element={<VendorSupport />} />
              <Route path="storefront" element={<VendorStorefront />} />
              <Route path="settings" element={<VendorSettings />} />
            </Route>
          </Route>
          <Route path="/admin/login" element={<AdminLogin />} />
          {/* Every other admin page needs a signed-in admin */}
          <Route element={<AdminAuthGuard />}>
          <Route path="/admin/ecommerce" element={<Navigate to="/admin/ecommerce/reports" replace />} />
          <Route path="/admin/ecommerce/reports" element={<AdminEcommerceReports />} />
          <Route path="/admin/ecommerce/orders" element={<AdminEcommerceOrders />} />
          <Route path="/admin/ecommerce/orders/edit/:id" element={<AdminEcommerceOrderEdit />} />
          <Route path="/admin/ecommerce/orders/create" element={<AdminEcommerceOrderEdit />} />
          <Route path="/admin/ecommerce/order-approval" element={<AdminOrderApproval />} />
          <Route path="/admin/ecommerce/incomplete-orders" element={<AdminEcommerceIncompleteOrders />} />
          <Route path="/admin/ecommerce/incomplete-orders/view/:id" element={<StandaloneCheckout />} />
          <Route path="/admin/ecommerce/order-returns" element={<AdminEcommerceOrderReturns />} />
          <Route path="/admin/ecommerce/shipments" element={<AdminEcommerceShipments />} />
          <Route path="/admin/ecommerce/invoices" element={<AdminEcommerceInvoices />} />
          <Route path="/admin/ecommerce/invoices/print/:orderId" element={<OrderInvoice />} />
          <Route path="/admin/ecommerce/products" element={<AdminEcommerceProducts />} />
          <Route path="/admin/ecommerce/pending-products" element={<AdminEcommerceProducts pendingOnly />} />
          <Route path="/admin/ecommerce/products/edit/:id" element={<FreshProductEdit />} />
          <Route path="/admin/ecommerce/products/create" element={<AdminEcommerceProductEdit key="create" />} />
          <Route path="/admin/ecommerce/product-prices" element={<AdminEcommerceProductPrices />} />
          <Route path="/admin/ecommerce/product-inventory" element={<AdminEcommerceProductInventory />} />
          <Route path="/admin/ecommerce/product-categories" element={<AdminEcommerceProductCategories />} />
          <Route path="/admin/ecommerce/product-tags" element={<AdminEcommerceProductTags />} />
          <Route path="/admin/ecommerce/product-tags/create" element={<AdminEcommerceProductTagEdit />} />
          <Route path="/admin/ecommerce/product-tags/edit/:id" element={<AdminEcommerceProductTagEdit />} />
          <Route path="/admin/ecommerce/product-attribute-sets" element={<AdminEcommerceProductAttributeSets />} />
          <Route path="/admin/ecommerce/product-attribute-sets/create" element={<AdminEcommerceProductAttributeSetEdit />} />
          <Route path="/admin/ecommerce/product-attribute-sets/edit/:id" element={<AdminEcommerceProductAttributeSetEdit />} />
          <Route path="/admin/ecommerce/options" element={<AdminEcommerceProductOptions />} />
          <Route path="/admin/ecommerce/options/create" element={<AdminEcommerceProductOptionEdit />} />
          <Route path="/admin/ecommerce/options/edit/:id" element={<AdminEcommerceProductOptionEdit />} />
          <Route path="/admin/ecommerce/product-collections" element={<AdminEcommerceProductCollections />} />
          <Route path="/admin/ecommerce/product-collections/create" element={<AdminEcommerceProductCollectionEdit />} />
          <Route path="/admin/ecommerce/product-collections/edit/:id" element={<AdminEcommerceProductCollectionEdit />} />
          <Route path="/admin/ecommerce/product-labels" element={<AdminEcommerceProductLabels />} />
          <Route path="/admin/ecommerce/product-labels/create" element={<AdminEcommerceProductLabelEdit />} />
          <Route path="/admin/ecommerce/product-labels/edit/:id" element={<AdminEcommerceProductLabelEdit />} />
          <Route path="/admin/ecommerce/brands" element={<AdminEcommerceBrands />} />
          <Route path="/admin/ecommerce/brands/create" element={<AdminEcommerceBrandEdit />} />
          <Route path="/admin/ecommerce/brands/edit/:id" element={<AdminEcommerceBrandEdit />} />
          <Route path="/admin/ecommerce/reviews" element={<AdminEcommerceReviews />} />
          <Route path="/admin/ecommerce/reviews/create" element={<AdminEcommerceReviewCreate />} />
          <Route path="/admin/ecommerce/flash-sales" element={<AdminEcommerceFlashSales />} />
          <Route path="/admin/ecommerce/flash-sales/create" element={<AdminEcommerceFlashSaleEdit />} />
          <Route path="/admin/ecommerce/flash-sales/edit/:id" element={<AdminEcommerceFlashSaleEdit />} />
          <Route path="/admin/ecommerce/discounts" element={<AdminEcommerceDiscounts />} />
          <Route path="/admin/ecommerce/discounts/create" element={<AdminEcommerceDiscountEdit />} />
          <Route path="/admin/ecommerce/discounts/edit/:id" element={<AdminEcommerceDiscountEdit />} />
          <Route path="/admin/customers" element={<AdminEcommerceCustomers />} />
          <Route path="/admin/customers/create" element={<AdminEcommerceCustomerEdit />} />
          <Route path="/admin/customers/edit/:id" element={<AdminEcommerceCustomerEdit />} />
          <Route path="/admin/ecommerce/specification-groups" element={<AdminEcommerceSpecificationGroups />} />
          <Route path="/admin/ecommerce/specification-groups/create" element={<AdminEcommerceSpecificationGroupEdit />} />
          <Route path="/admin/ecommerce/specification-groups/edit/:id" element={<AdminEcommerceSpecificationGroupEdit />} />
          <Route path="/admin/ecommerce/specification-attributes" element={<AdminEcommerceSpecificationAttributes />} />
          <Route path="/admin/ecommerce/specification-attributes/create" element={<AdminEcommerceSpecificationAttributeEdit />} />
          <Route path="/admin/ecommerce/specification-attributes/edit/:id" element={<AdminEcommerceSpecificationAttributeEdit />} />
          <Route path="/admin/ecommerce/specification-tables" element={<AdminEcommerceSpecificationTables />} />
          <Route path="/admin/ecommerce/specification-tables/create" element={<AdminEcommerceSpecificationTableEdit />} />
          <Route path="/admin/ecommerce/specification-tables/edit/:id" element={<AdminEcommerceSpecificationTableEdit />} />
          <Route path="/admin/product-specification/groups" element={<Navigate to="/admin/ecommerce/specification-groups" replace />} />
          <Route path="/admin/product-specification/attributes" element={<Navigate to="/admin/ecommerce/specification-attributes" replace />} />
          <Route path="/admin/product-specification/tables" element={<Navigate to="/admin/ecommerce/specification-tables" replace />} />
          <Route path="/admin/product-specification/groups/create" element={<Navigate to="/admin/ecommerce/specification-groups/create" replace />} />
          <Route path="/admin/product-specification/attributes/create" element={<Navigate to="/admin/ecommerce/specification-attributes/create" replace />} />
          <Route path="/admin/product-specification/tables/create" element={<Navigate to="/admin/ecommerce/specification-tables/create" replace />} />
          <Route path="/admin/product-specification/groups/edit/:id" element={<AdminEcommerceSpecificationGroupEdit />} />
          <Route path="/admin/product-specification/attributes/edit/:id" element={<AdminEcommerceSpecificationAttributeEdit />} />
          <Route path="/admin/product-specification/tables/edit/:id" element={<AdminEcommerceSpecificationTableEdit />} />
          <Route path="/admin/marketplaces/reports" element={<AdminMarketplaceReports />} />
          <Route path="/admin/marketplaces/stores" element={<AdminMarketplaceStores />} />
          <Route path="/admin/marketplaces/stores/create" element={<AdminMarketplaceStoreEdit />} />
          <Route path="/admin/marketplaces/stores/edit/:id" element={<AdminMarketplaceStoreEdit />} />
          <Route path="/admin/marketplaces/withdrawals" element={<AdminMarketplaceWithdrawals />} />
          <Route
            path="/admin/marketplaces/withdrawals/edit/:id"
            element={<AdminMarketplaceWithdrawalEdit />}
          />
          <Route path="/admin/pages" element={<AdminPages />} />
          <Route path="/admin/pages/create" element={<AdminPageEdit />} />
          <Route path="/admin/pages/edit/:id" element={<AdminPageEdit />} />
          <Route path="/admin/blogs" element={<AdminBlogs />} />
          <Route path="/admin/blogs/create" element={<AdminBlogEdit />} />
          <Route path="/admin/blogs/edit/:id" element={<AdminBlogEdit />} />
          <Route path="/admin/blog/posts" element={<Navigate to="/admin/blogs" replace />} />
          <Route path="/admin/blog/posts/create" element={<Navigate to="/admin/blogs/create" replace />} />
          <Route path="/admin/blog/posts/edit/:id" element={<AdminBlogEdit />} />
          <Route path="/admin/blog/categories" element={<AdminBlogCategories />} />
          <Route path="/admin/blog/categories/create" element={<AdminBlogCategories />} />
          <Route path="/admin/blog/categories/edit/:id" element={<AdminBlogCategories />} />
          <Route path="/admin/payouts" element={<Navigate to="/admin/marketplaces/withdrawals" replace />} />
          <Route path="/admin/vendors" element={<Navigate to="/admin/marketplaces/stores" replace />} />
          <Route path="/admin/*" element={<AdminRoutes />} />
          </Route>

          {/* Unknown URLs get a real "not found" page instead of a redirect to the home page (soft 404). */}
          <Route element={<PublicLayout />}>
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
        <BootScreenDone />
        </Suspense>
      </Router>
    </ShopProvider>
  );
}

export default App;
