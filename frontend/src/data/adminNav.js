import {
  LayoutDashboard,
  ShoppingBag,
  Store,
  FileText,
  Newspaper,
  CreditCard,
  Megaphone,
  Mail,
  Images,
  HelpCircle,
  Send,
  MapPin,
  Image,
  Palette,
  Wrench,
  Settings,
  Shield,
  Sliders,
  ListChecks,
  Share2,
  Percent,
} from 'lucide-react';

/** Sidebar structure mirrored from https://jaipurio.in/admin */
export const adminNav = [
  { id: 'dashboard', title: 'Dashboard', path: '/admin', icon: LayoutDashboard },
  {
    id: 'ecommerce',
    title: 'Ecommerce',
    icon: ShoppingBag,
    badgeKey: 'pendingActions',
    children: [
      { title: 'Report', path: '/admin/ecommerce/reports' },
      { title: 'Order approval', path: '/admin/ecommerce/order-approval', badgeKey: 'pendingOrders' },
      { title: 'Orders', path: '/admin/ecommerce/orders' },
      { title: 'Incomplete orders', path: '/admin/ecommerce/incomplete-orders' },
      { title: 'Order returns', path: '/admin/ecommerce/order-returns', badgeKey: 'pendingReturns' },
      { title: 'Shipments', path: '/admin/ecommerce/shipments' },
      { title: 'Invoices', path: '/admin/ecommerce/invoices' },
      { title: 'Products', path: '/admin/ecommerce/products' },
      { title: 'Pending products', path: '/admin/ecommerce/pending-products', badgeKey: 'pendingProducts' },
      { title: 'Product Prices', path: '/admin/ecommerce/product-prices' },
      { title: 'Product Inventory', path: '/admin/ecommerce/product-inventory' },
      { title: 'Product categories', path: '/admin/ecommerce/product-categories' },
      { title: 'Product tags', path: '/admin/ecommerce/product-tags' },
      { title: 'Product attributes', path: '/admin/ecommerce/product-attribute-sets' },
      { title: 'Product options', path: '/admin/ecommerce/options' },
      { title: 'Product collections', path: '/admin/ecommerce/product-collections' },
      { title: 'Product labels', path: '/admin/ecommerce/product-labels' },
      { title: 'Brands', path: '/admin/ecommerce/brands' },
      { title: 'Reviews', path: '/admin/ecommerce/reviews', badgeKey: 'pendingReviews' },
      { title: 'Flash sales', path: '/admin/ecommerce/flash-sales' },
      { title: 'Discounts', path: '/admin/ecommerce/discounts' },
      { title: 'Customers', path: '/admin/customers' },
    ],
  },
  {
    id: 'product-specification',
    title: 'Product Specification',
    icon: ListChecks,
    children: [
      { title: 'Specification Groups', path: '/admin/ecommerce/specification-groups' },
      { title: 'Specification Attributes', path: '/admin/ecommerce/specification-attributes' },
      { title: 'Specification Tables', path: '/admin/ecommerce/specification-tables' },
    ],
  },
  {
    id: 'marketplace',
    title: 'Marketplace',
    icon: Store,
    children: [
      // New seller sign-ups waiting for approval: first, so it is easy to find.
      { title: 'Seller join requests', path: '/admin/marketplace/unverified-vendors', badgeKey: 'pendingVendors' },
      { title: 'Active vendors', path: '/admin/marketplace/active-vendors' },
      { title: 'Blocked vendors', path: '/admin/marketplace/blocked-vendors' },
      { title: 'Stores', path: '/admin/marketplaces/stores' },
      { title: 'Withdrawals', path: '/admin/marketplaces/withdrawals', badgeKey: 'pendingPayouts' },
      { title: 'Reports', path: '/admin/marketplaces/reports' },
    ],
  },
  { id: 'pages', title: 'Pages', path: '/admin/pages', icon: FileText },
  { id: 'city-pages', title: 'City Pages', path: '/admin/city-pages', icon: MapPin },
  {
    id: 'blog',
    title: 'Blog',
    icon: Newspaper,
    children: [
      { title: 'Posts', path: '/admin/blogs' },
      { title: 'Categories', path: '/admin/blog/categories' },
      { title: 'Tags', path: '/admin/blog/tags' },
    ],
  },
  {
    id: 'payments',
    title: 'Payments',
    icon: CreditCard,
    children: [
      { title: 'Transactions', path: '/admin/payments' },
      { title: 'Logs', path: '/admin/payments/logs' },
      { title: 'Payment methods', path: '/admin/payments/methods' },
      { title: 'Transaction Ledger', path: '/admin/ledger' },
    ],
  },
  {
    id: 'affiliates',
    title: 'Affiliate Program',
    path: '/admin/affiliates',
    icon: Share2,
  },
  {
    id: 'ads',
    title: 'Ads',
    icon: Megaphone,
    children: [
      { title: 'Ads', path: '/admin/ads' },
      { title: 'Ads Settings', path: '/admin/ads/settings' },
    ],
  },
  {
    id: 'contact',
    title: 'Contact',
    icon: Mail,
    badgeKey: 'contacts',
    children: [
      { title: 'Contacts', path: '/admin/contacts' },
      { title: 'Custom Fields', path: '/admin/contacts/custom-fields' },
    ],
  },
  { id: 'slides', title: 'Simple Sliders', path: '/admin/simple-sliders', icon: Images },
  {
    id: 'faqs',
    title: 'FAQs',
    icon: HelpCircle,
    children: [
      { title: 'FAQs', path: '/admin/faqs' },
      { title: 'FAQ Categories', path: '/admin/faqs/categories' },
    ],
  },
  { id: 'newsletter', title: 'Newsletters', path: '/admin/newsletters', icon: Send },
  {
    id: 'locations',
    title: 'Locations',
    icon: MapPin,
    children: [
      { title: 'Countries', path: '/admin/locations/countries' },
      { title: 'States', path: '/admin/locations/states' },
      { title: 'Cities', path: '/admin/locations/cities' },
      { title: 'Location Importer', path: '/admin/locations/importer' },
      { title: 'Location Exporter', path: '/admin/locations/exporter' },
    ],
  },
  { id: 'media', title: 'Media', path: '/admin/media', icon: Image },
  {
    id: 'appearance',
    title: 'Appearance',
    icon: Palette,
    children: [
      { title: 'Banners', path: '/admin/banners' },
      { title: 'Menus', path: '/admin/menus' },
      { title: 'Widgets', path: '/admin/widgets' },
      { title: 'Theme Options', path: '/admin/theme/options/opt-text-subsection-general' },
      { title: 'Home Page', path: '/admin/theme/home-page' },
      { title: 'Footer', path: '/admin/theme/footer' },
      { title: 'Popup', path: '/admin/theme/popup' },
      { title: 'Product Page', path: '/admin/theme/product-page' },
      { title: 'Custom CSS', path: '/admin/theme/custom-css' },
      { title: 'Custom JS', path: '/admin/theme/custom-js' },
      { title: 'Custom HTML', path: '/admin/theme/custom-html' },
      { title: 'Robots.txt Editor', path: '/admin/theme/robots-txt' },
    ],
  },
  {
    id: 'tools',
    title: 'Tools',
    icon: Wrench,
    children: [
      { title: 'Export/Import Data', path: '/admin/tools/data-synchronize' },
    ],
  },
  { id: 'charges', title: 'Charges & Commission', path: '/admin/charges', icon: Percent },
  { id: 'settings', title: 'Settings', path: '/admin/settings', icon: Settings },
  { id: 'platform', title: 'Platform Administration', path: '/admin/system', icon: Sliders },
];

export function flattenAdminNav() {
  const items = [];
  adminNav.filter((item) => !item.hidden).forEach((item) => {
    if (item.path) items.push({ title: item.title, path: item.path, group: item.title });
    (item.children || []).forEach((child) => {
      items.push({ title: child.title, path: child.path, group: item.title });
    });
  });
  return items;
}

/**
 * The one sub-menu path that the current page belongs to: the longest menu path that is the page
 * itself or a parent of it. So /admin/payments/logs lights up "Logs" only, not "Transactions" too
 * (QA 69, 70, 125: two menu items were selected together).
 */
export function bestNavPath(pathname) {
  let best = '';
  for (const item of adminNav) {
    const paths = [item.path, ...(item.children || []).map((c) => c.path)].filter(Boolean);
    for (const p of paths) {
      if (p === '/admin') continue;
      if ((pathname === p || pathname.startsWith(`${p}/`)) && p.length > best.length) best = p;
    }
  }
  return best;
}

export function isNavItemActive(item, pathname) {
  if (item.id === 'appearance' && (pathname.startsWith('/admin/theme') || pathname.startsWith('/admin/appearance'))) {
    return true;
  }
  if (item.id === 'tools' && pathname.startsWith('/admin/tools')) {
    return true;
  }
  if (item.id === 'platform' && (pathname === '/admin/system' || pathname.startsWith('/admin/system') || pathname.startsWith('/admin/platform'))) {
    return true;
  }
  // One lit item only (QA 69, 70, 125): when the page matches a longer menu path, that one wins.
  const best = bestNavPath(pathname);
  if (best) {
    return item.path === best || (item.children || []).some((child) => child.path === best);
  }
  if (item.path) {
    if (item.path === '/admin') return pathname === '/admin';
    return pathname === item.path || pathname.startsWith(`${item.path}/`);
  }
  return (item.children || []).some(
    (child) => pathname === child.path || pathname.startsWith(`${child.path}/`)
  );
}

export function isChildNavActive(path, pathname) {
  if (!path) return false;
  if (path === '/admin') return pathname === '/admin';
  if (path.includes('/theme/options') && pathname.includes('/theme/options')) return true;
  if (path.includes('data-synchronize') && (pathname.includes('data-synchronize') || pathname.includes('import-export'))) return true;
  const best = bestNavPath(pathname);
  if (best) return best === path;
  return pathname === path || pathname.startsWith(`${path}/`);
}
