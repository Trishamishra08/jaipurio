import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { mediaUrl } from '../../data/cloudinaryMedia';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  LayoutDashboard, Package, PlusCircle, Archive, 
  ShoppingCart, RotateCcw, IndianRupee, CreditCard, 
  Star, Bell, Settings,
  Search, MessageSquare, Menu, X, LogOut, Truck, PackageOpen, Store, ClipboardCheck
} from 'lucide-react';
import '../admin/admin.css';
import api from '../../utils/api';
import { disablePush } from '../../services/pushNotificationService';
import { clearVendorSession } from '../../utils/vendorSession';
import { notificationsChanged, useUnreadCount } from '../../utils/useUnreadCount';
import PushPermissionPrompt from '../shared/PushPermissionPrompt';
import { useVendorAwaitingCount } from '../../utils/useVendorAwaitingCount';

const VendorLayout = () => {
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(window.innerWidth >= 1024);
  // Header search: finds the seller's own products (by name or SKU) on the Products page.
  const [searchText, setSearchText] = useState('');
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const runSearch = (e) => {
    e.preventDefault();
    const q = searchText.trim();
    navigate(q ? `/vendor/products?q=${encodeURIComponent(q)}` : '/vendor/products');
    setMobileSearchOpen(false);
  };

  const handleSignOut = async () => {
    // Remove this device from the seller's push list while the login is still valid.
    await disablePush('vendor');
    clearVendorSession();
    if (window.showVendorToast) {
      window.showVendorToast('Logged out successfully!', 'success');
    }
    navigate('/vendor/login');
  };
  const [showNotifications, setShowNotifications] = useState(false);
  const [showMessages, setShowMessages] = useState(false);
  const [vendorNotifications, setVendorNotifications] = useState([]);
  const [unreadCount] = useUnreadCount('vendor');
  // Orders waiting for this seller's approval (shared with the dashboard card): every 30 s,
  // when the app/tab comes back, on a push and after an accept.
  const awaitingCount = useVendorAwaitingCount();
  const awaitingOrders = awaitingCount || 0;

  // New-order pop-up: whenever the waiting count goes up while the seller panel is open, in the
  // app and on the website alike. It does not depend on push being allowed on this device
  // (a push, when it works, also shows on the phone when the panel is closed).
  const [newOrderAlert, setNewOrderAlert] = useState(0);
  const lastAwaiting = useRef(null);
  useEffect(() => {
    if (awaitingCount == null) return;
    const before = lastAwaiting.current;
    lastAwaiting.current = awaitingCount;
    if (before != null && awaitingCount > before) {
      setNewOrderAlert(awaitingCount - before);
      try {
        navigator.vibrate?.([120, 60, 120]);
      } catch {
        /* not supported */
      }
    }
  }, [awaitingCount]);

  const fetchVendorNotifications = useCallback(async () => {
    try {
      if (localStorage.getItem('vendor_token') === 'demo-vendor-token') return;
      const res = await api.get('/notifications/me');
      if (res.data.success) {
        setVendorNotifications(res.data.data.notifications);
      }
    } catch (err) { /* silently fail */ }
  }, []);

  const handleMarkAllReadHeader = async () => {
    try {
      await api.patch('/notifications/mark-all-read');
      setVendorNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
      notificationsChanged();
    } catch (err) { /* silently fail */ }
  };

  const notificationRef = useRef(null);
  const messageRef = useRef(null);
  const sidebarRef = useRef(null);

  const [toast, setToast] = useState(null);
  const [vendorProfile, setVendorProfile] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/vendors/profile')
      .then((res) => {
        if (!cancelled) setVendorProfile(res.data?.data?.vendor || null);
      })
      .catch(() => {
        /* header falls back to a generic label */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!showNotifications) return undefined;
    fetchVendorNotifications();
    const interval = setInterval(fetchVendorNotifications, 60000);
    // a push arriving while the dropdown is open refreshes it too
    window.addEventListener('jaipurio:notification', fetchVendorNotifications);
    return () => {
      clearInterval(interval);
      window.removeEventListener('jaipurio:notification', fetchVendorNotifications);
    };
  }, [showNotifications, fetchVendorNotifications]);

  useEffect(() => {
    window.showVendorToast = (message, type = 'success') => {
      setToast({ message, type });
      setTimeout(() => {
        setToast(null);
      }, 3000);
    };

    const handleClickOutside = (event) => {
      if (notificationRef.current && !notificationRef.current.contains(event.target)) {
        setShowNotifications(false);
      }
      if (messageRef.current && !messageRef.current.contains(event.target)) {
        setShowMessages(false);
      }
      // Close sidebar if clicking outside of it on mobile
      if (window.innerWidth < 1024 && sidebarRef.current && !sidebarRef.current.contains(event.target)) {
        const isHamburgerClick = event.target.closest('header button') || event.target.closest('header svg');
        if (!isHamburgerClick) {
          setSidebarOpen(false);
        }
      }
    };

    let prevWidth = window.innerWidth;
    const handleResize = () => {
      const currentWidth = window.innerWidth;
      if (prevWidth >= 1024 && currentWidth < 1024) {
        setSidebarOpen(false);
      } else if (prevWidth < 1024 && currentWidth >= 1024) {
        setSidebarOpen(true);
      }
      prevWidth = currentWidth;
    };

    document.addEventListener('click', handleClickOutside);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('click', handleClickOutside);
      window.removeEventListener('resize', handleResize);
      window.showVendorToast = null;
    };
  }, []);

  const navItems = [
    { name: 'Dashboard', path: '/vendor', icon: LayoutDashboard },
    { name: 'Products', path: '/vendor/products', icon: Package },
    { name: 'Add Product', path: '/vendor/add-product', icon: PlusCircle },
    { name: 'Inventory', path: '/vendor/inventory', icon: Archive },
    { name: 'Order approval', path: '/vendor/order-approval', icon: ClipboardCheck, badge: awaitingOrders > 0 ? awaitingOrders : null },
    { name: 'Orders', path: '/vendor/orders', icon: ShoppingCart },
    { name: 'Incomplete Orders', path: '/vendor/incomplete-orders', icon: PackageOpen },
    { name: 'Shipments', path: '/vendor/shipments', icon: Truck },
    { name: 'Returns', path: '/vendor/returns', icon: RotateCcw },
    { name: 'Logistics', path: '/vendor/logistics', icon: Truck },
    { name: 'Earnings', path: '/vendor/earnings', icon: IndianRupee },
    { name: 'Payouts', path: '/vendor/payouts', icon: CreditCard },
    { name: 'Reviews', path: '/vendor/reviews', icon: Star },
    { name: 'Notifications', path: '/vendor/notifications', icon: Bell, badge: unreadCount > 0 ? unreadCount : null },
    { name: 'Storefront', path: '/vendor/storefront', icon: Store },
    { name: 'Settings', path: '/vendor/settings', icon: Settings },
  ];

  return (
    <div className="h-screen flex bg-white font-dm">
      {/* Fixed Sidebar */}
      <aside 
        ref={sidebarRef}
        className={`fixed inset-y-0 left-0 z-50 bg-[#6F241D] text-white flex flex-col transition-all duration-300 ${
          sidebarOpen ? 'w-64 translate-x-0' : 'w-[72px] -translate-x-full lg:translate-x-0'
        } overflow-hidden`}
      >
        <div className={`h-14 flex items-center border-b border-white/10 shrink-0 ${
          sidebarOpen ? 'justify-between px-3' : 'justify-center px-0'
        }`}>
          <div className="flex items-center gap-2.5 min-w-0">
            {/* Cream badge: the maroon logo would disappear on the maroon sidebar. */}
            {sidebarOpen ? (
              <span className="inline-flex items-center rounded-lg bg-[#FFF8EE] px-1.5 py-0.5 shrink-0">
                <img src={mediaUrl('/jaipurio_logo_sidebar.png')} alt="jaipurio" className="h-10 w-auto object-contain" />
              </span>
            ) : (
              <img src="/favicon-96.png" alt="jaipurio" className="h-9 w-9 rounded-lg object-contain shrink-0" />
            )}
            <div className={`transition-all duration-300 overflow-hidden whitespace-nowrap ${sidebarOpen ? 'opacity-100 max-w-[160px]' : 'opacity-0 max-w-0 hidden'}`}>
              <p className="text-[9px] uppercase tracking-[0.18em] text-white/70">Artisan Panel</p>
            </div>
          </div>
          <button className={`lg:hidden text-white/70 hover:text-white ${sidebarOpen ? 'block' : 'hidden'}`} onClick={() => setSidebarOpen(false)}><X size={20} /></button>
        </div>
        
        <div 
          className="flex-1 overflow-y-auto scrollbar-hide pb-6"
          onWheel={(e) => e.stopPropagation()}
          style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
        >
          <div className="w-full py-3 px-3 space-y-0.5 mt-2">
            {navItems.map((item) => (
              <NavLink
                key={item.name}
                to={item.path}
                end={item.path === '/vendor'}
                onClick={() => {
                  if (window.innerWidth < 1024) {
                    setSidebarOpen(false);
                  }
                }}
                className={({ isActive }) =>
                  `flex items-center px-4 py-2.5 rounded-lg transition-all duration-200 ${
                    isActive 
                      ? 'bg-white/10 text-white font-medium shadow-[0_4px_12px_rgba(0,0,0,0.1)] backdrop-blur-sm' 
                      : 'text-white/70 hover:bg-white/5 hover:text-white'
                  } ${!sidebarOpen ? 'justify-center px-0' : 'justify-between'}`
                }
                title={!sidebarOpen ? item.name : ""}
              >
                <div className="flex items-center gap-3">
                  <item.icon size={18} className="shrink-0" />
                  <span className={`text-[13px] font-medium font-poppins transition-all duration-300 whitespace-nowrap overflow-hidden ${
                    sidebarOpen ? 'opacity-100 max-w-full block' : 'opacity-0 max-w-0 hidden'
                  }`}>
                    {item.name}
                  </span>
                </div>
                {item.badge && sidebarOpen && (
                  <span className="bg-red-500 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full leading-none shrink-0">
                    {item.badge}
                  </span>
                )}
                {item.badge && !sidebarOpen && (
                  <span className="absolute top-2 right-2 w-2 h-2 bg-red-500 rounded-full"></span>
                )}
              </NavLink>
            ))}
            
            {/* Sign Out Button */}
            <button
              onClick={handleSignOut}
              className={`w-full flex items-center px-4 py-2.5 mt-2 rounded-lg transition-all duration-200 text-white/70 hover:bg-white/5 hover:text-white ${
                !sidebarOpen ? 'justify-center px-0' : 'justify-between'
              }`}
              title={!sidebarOpen ? "Sign Out" : ""}
            >
              <div className="flex items-center gap-3">
                <LogOut size={18} className="shrink-0 text-red-400" />
                <span className={`text-[13px] font-medium font-poppins transition-all duration-300 whitespace-nowrap overflow-hidden ${
                  sidebarOpen ? 'opacity-100 max-w-full block' : 'opacity-0 max-w-0 hidden'
                }`}>
                  Sign Out
                </span>
              </div>
            </button>
          </div>

          {/* Bottom Card */}
          <div className={`px-4 pb-4 pt-2 transition-all overflow-hidden ${sidebarOpen ? 'opacity-100 max-h-48' : 'opacity-0 max-h-0 p-0'}`}>
            <div className="bg-gradient-to-br from-white/10 to-white/5 border border-white/10 rounded-xl p-3.5 text-center backdrop-blur-md relative overflow-hidden">
               <div className="absolute top-0 right-0 w-16 h-16 bg-brand-gold/20 rounded-full blur-xl -translate-y-1/2 translate-x-1/2"></div>
               <h4 className="text-[13px] font-bold text-white mb-1">Grow Your Workshop</h4>
               <p className="text-[11px] text-white/70 mb-3 leading-relaxed">Reach more craft lovers across India with jaipurio.</p>
               <button onClick={() => window.showVendorToast?.("Opening growth tips...", "success")} className="w-full bg-white text-[#6F241D] text-[11px] font-bold py-1.5 rounded-lg hover:bg-gray-100 transition-colors shadow-sm">
                 Learn More
               </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main 
        className={`flex-1 overflow-y-auto overflow-x-hidden h-screen bg-[#f6f3ef] overscroll-contain touch-pan-y transition-all duration-300 ${
          sidebarOpen ? 'ml-0 lg:ml-64' : 'ml-0 lg:ml-[72px]'
        }`}
        onWheel={(e) => e.stopPropagation()}
        style={{ WebkitOverflowScrolling: 'touch' }} 
      >
        {/* Sticky Header */}
        <header className="sticky top-0 h-14 bg-white border-b border-gray-100 flex items-center justify-between px-6 z-40 shadow-sm shrink-0">
          <div className="flex items-center gap-4 flex-1">
            <button className="text-gray-500 hover:text-gray-900 shrink-0" onClick={() => setSidebarOpen(!sidebarOpen)}>
              <Menu size={24} />
            </button>
            <h2 className="block text-[13px] sm:text-[15px] font-serif font-black text-black shrink-0 tracking-wide uppercase">Vendor Panel</h2>
            <div className="hidden md:flex items-center justify-center flex-1">
              <form role="search" onSubmit={runSearch} className="relative w-full max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={14} />
                <input
                  type="search"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Search your products by name or SKU"
                  aria-label="Search your products"
                  className="w-full pl-8 pr-4 py-1.5 bg-white border border-gray-200 rounded-full text-[12px] focus:outline-none focus:ring-1 focus:ring-[#6F241D]/50 focus:border-[#6F241D] transition-all font-sans font-medium text-gray-800 shadow-sm"
                />
              </form>
            </div>
          </div>
          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            {/* Mobile Search */}
            <button
              type="button"
              aria-label="Search your products"
              onClick={() => setMobileSearchOpen((open) => !open)}
              className="block md:hidden text-gray-500 hover:text-[#6F241D] transition-colors"
            >
              <Search size={20} />
            </button>

            {/* Notifications */}
            <div ref={notificationRef} className="relative">
              <button 
                onClick={() => { setShowNotifications(!showNotifications); setShowMessages(false); }} 
                className="relative text-gray-500 hover:text-[#6F241D] transition-colors"
              >
                <Bell size={20} />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-red-500 border-2 border-white rounded-full text-[7px] font-bold text-white flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>
              {showNotifications && (
                <div className="absolute right-0 mt-3 w-72 bg-white rounded-xl shadow-lg border border-gray-100 overflow-hidden z-50">
                  <div className="p-3 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
                    <h3 className="text-[12px] font-bold text-gray-900">Notifications {unreadCount > 0 && <span className="text-red-500">({unreadCount})</span>}</h3>
                    {unreadCount > 0 && (
                      <button onClick={handleMarkAllReadHeader} className="text-[10px] text-[#6F241D] font-semibold hover:underline">Mark all read</button>
                    )}
                  </div>
                  <div className="max-h-[300px] overflow-y-auto">
                    {vendorNotifications.length === 0 ? (
                      <div className="p-6 text-center">
                        <Bell className="text-gray-300 mx-auto mb-2" size={20} />
                        <p className="text-[11px] text-gray-400">No notifications yet</p>
                      </div>
                    ) : vendorNotifications.slice(0, 5).map((n) => (
                      <div 
                        key={n._id} 
                        className={`p-3 border-b border-gray-50 hover:bg-gray-50/50 cursor-pointer transition-colors last:border-0 ${!n.isRead ? 'bg-blue-50/30' : ''}`}
                        onClick={() => {
                          if (!n.isRead) api.patch(`/notifications/${n._id}/read`).then(notificationsChanged).catch(() => {});
                          navigate(n.link && n.link.startsWith('/vendor') ? n.link : '/vendor/notifications');
                          setShowNotifications(false);
                        }}
                      >
                        <div className="flex items-start gap-2">
                          <p className={`text-[11px] font-bold flex-1 ${!n.isRead ? 'text-gray-800' : 'text-gray-600'}`}>{n.title}</p>
                          {!n.isRead && <span className="w-1.5 h-1.5 bg-red-500 rounded-full shrink-0 mt-1"></span>}
                        </div>
                        <p className="text-[10px] text-gray-500 mt-0.5 leading-tight line-clamp-1">{n.message}</p>
                        <p className="text-[9px] text-gray-400 mt-1 font-medium">
                          {Math.floor((Date.now() - new Date(n.createdAt)) / 60000) < 60
                            ? `${Math.floor((Date.now() - new Date(n.createdAt)) / 60000)}m ago`
                            : Math.floor((Date.now() - new Date(n.createdAt)) / 3600000) < 24
                            ? `${Math.floor((Date.now() - new Date(n.createdAt)) / 3600000)}h ago`
                            : new Date(n.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                        </p>
                      </div>
                    ))}
                  </div>
                  <div className="p-2 text-center border-t border-gray-100 bg-gray-50/50">
                     <button onClick={() => { navigate('/vendor/notifications'); setShowNotifications(false); }} className="text-[11px] font-bold text-[#6F241D] hover:underline">View All Notifications</button>
                  </div>
                </div>
              )}
            </div>

            {/* Messages */}
            <div ref={messageRef} className="relative hidden sm:block">
              <button 
                onClick={() => { setShowMessages(!showMessages); setShowNotifications(false); }} 
                className="relative text-gray-500 hover:text-[#6F241D] transition-colors"
              >
                <MessageSquare size={20} />
                <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-red-500 border-2 border-white rounded-full text-[7px] font-bold text-white flex items-center justify-center">2</span>
              </button>
              {showMessages && (
                <div className="absolute right-0 mt-3 w-72 bg-white rounded-xl shadow-lg border border-gray-100 overflow-hidden z-50">
                  <div className="p-3 border-b border-gray-100 bg-gray-50/50">
                    <h3 className="text-[12px] font-bold text-gray-900">Recent Messages</h3>
                  </div>
                  <div className="max-h-[300px] overflow-y-auto">
                    {[
                      { name: 'Support Team', time: '10:30 AM', msg: 'Your issue #1029 has been resolved.' },
                      { name: 'Rohit Sharma', time: 'Yesterday', msg: 'Can I change my delivery address?' }
                    ].map((m, i) => (
                      <div key={i} className="p-3 border-b border-gray-50 hover:bg-gray-50/50 cursor-pointer transition-colors last:border-0 flex gap-3 items-start">
                        <div className="w-8 h-8 rounded-full bg-green-100 flex items-center justify-center shrink-0">
                          <span className="text-[#6F241D] font-bold text-[10px]">{m.name.charAt(0)}</span>
                        </div>
                        <div>
                          <div className="flex justify-between items-baseline gap-2">
                            <p className="text-[11px] font-bold text-gray-800">{m.name}</p>
                            <p className="text-[9px] text-gray-400 font-medium shrink-0">{m.time}</p>
                          </div>
                          <p className="text-[10px] text-gray-500 mt-0.5 leading-tight line-clamp-1">{m.msg}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="p-2 text-center border-t border-gray-100 bg-gray-50/50">
                     <button className="text-[11px] font-bold text-[#6F241D] hover:underline">Open Inbox</button>
                  </div>
                </div>
              )}
            </div>

            <div className="h-6 w-px bg-gray-200 hidden sm:block"></div>
            <div className="flex items-center gap-2 cursor-pointer" onClick={() => navigate('/vendor/settings')}>
              <div className="text-right hidden sm:block">
                <p className="text-[12px] font-bold text-gray-900 font-sans leading-tight">{vendorProfile?.storeName || vendorProfile?.fullName || 'My store'}</p>
                <p className="text-[10px] font-medium text-gray-500 font-poppins">Vendor</p>
              </div>
              <img
                src={`https://ui-avatars.com/api/?name=${encodeURIComponent(vendorProfile?.storeName || vendorProfile?.fullName || 'Vendor')}&background=6F241D&color=fff`}
                alt="Vendor"
                className="w-8 h-8 rounded-full border border-gray-100 shadow-sm"
              />
            </div>
          </div>
        </header>

        {/* Phone search bar (the header has no room for the box) */}
        {mobileSearchOpen && (
          <form role="search" onSubmit={runSearch} className="md:hidden sticky top-14 z-30 bg-white border-b border-gray-100 px-4 py-2 flex gap-2">
            <input
              type="search"
              autoFocus
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Product name or SKU"
              aria-label="Search your products"
              className="flex-1 min-w-0 px-3 py-2 border border-gray-200 rounded-full text-[13px] focus:outline-none focus:ring-1 focus:ring-[#6F241D]/50 focus:border-[#6F241D]"
            />
            <button type="submit" className="px-4 py-2 rounded-full bg-[#6F241D] text-white text-[12px] font-semibold">Search</button>
          </form>
        )}

        {/* Content Area */}
        <div className="p-4 md:p-5 lg:p-6 min-h-[calc(100vh-56px)]">
          <PushPermissionPrompt
            role="vendor"
            title="Get new orders the moment they arrive"
            text="Turn on notifications to hear about new orders, returns, payouts and product approvals, even when this tab is closed."
            className="mb-4"
          />
          <Outlet />
        </div>
      </main>

      {/* New order pop-up (see newOrderAlert above) */}
      <AnimatePresence>
        {newOrderAlert > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -30 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -30 }}
            className="fixed top-3 left-1/2 -translate-x-1/2 z-[10000] w-[min(94vw,24rem)] rounded-2xl bg-white border border-amber-200 shadow-[0_12px_30px_rgba(0,0,0,0.15)] p-3.5"
            role="alert"
          >
            <p className="text-[13px] font-bold text-slate-800">
              {newOrderAlert === 1 ? 'New order received' : `${newOrderAlert} new orders received`}
            </p>
            <p className="text-[12px] text-slate-600 mt-0.5">Please check and accept it to start packing.</p>
            <div className="flex justify-end gap-2 mt-2.5">
              <button type="button" className="admin-btn-light" onClick={() => setNewOrderAlert(0)}>
                Later
              </button>
              <button
                type="button"
                className="admin-btn-primary"
                onClick={() => {
                  setNewOrderAlert(0);
                  navigate('/vendor/order-approval');
                }}
              >
                View order
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Premium Toast Container */}
      <AnimatePresence>
        {toast && (
          <motion.div 
            initial={{ opacity: 0, y: -40, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -40, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className={`fixed top-4 left-1/2 -translate-x-1/2 z-[9999] px-4 py-2.5 rounded-xl shadow-[0_10px_25px_rgba(0,0,0,0.08)] flex items-center gap-2.5 min-w-[280px] border backdrop-blur-md ${
              toast.type === 'success' 
                ? 'bg-emerald-50/95 text-emerald-800 border-emerald-100/80 shadow-emerald-100/20' 
                : toast.type === 'warning'
                ? 'bg-rose-50/95 text-rose-800 border-rose-100/80 shadow-rose-100/20'
                : 'bg-amber-50/95 text-amber-800 border-amber-100/80 shadow-amber-100/20'
            }`}
          >
            <span className="text-sm shrink-0">
              {toast.type === 'success' ? '🌿' : toast.type === 'warning' ? '⚠️' : '⚡'}
            </span>
            <span className="text-[12px] font-bold font-sans tracking-wide">{toast.message}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default VendorLayout;
