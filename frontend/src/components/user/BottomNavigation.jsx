import React, { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Home as HomeIcon, Heart, ShoppingBag, Package, User } from 'lucide-react';
import { useShop } from '../../context/ShopContext';

const TYPING_FIELDS = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=range]), textarea, select, [contenteditable="true"]';

/** Marks <html> with .jp-typing while a text field has focus, so bottom bars step aside for the keyboard. */
const useTypingClass = () => {
  useEffect(() => {
    const root = document.documentElement;
    const onIn = (e) => {
      if (e.target?.matches?.(TYPING_FIELDS)) root.classList.add('jp-typing');
    };
    const onOut = () => {
      // Moving from one field to the next keeps the keyboard open: check after focus settles.
      setTimeout(() => {
        if (!document.activeElement?.matches?.(TYPING_FIELDS)) root.classList.remove('jp-typing');
      }, 50);
    };
    document.addEventListener('focusin', onIn);
    document.addEventListener('focusout', onOut);
    return () => {
      document.removeEventListener('focusin', onIn);
      document.removeEventListener('focusout', onOut);
      root.classList.remove('jp-typing');
    };
  }, []);
};

const BottomNavigation = () => {
  const location = useLocation();
  const { cartCount, wishlistCount } = useShop();
  useTypingClass();

  const navItems = [
    { label: 'Home', path: '/', icon: HomeIcon },
    { label: 'Wishlist', path: '/wishlist', icon: Heart },
    { label: 'Shop', path: '/shop', icon: ShoppingBag },
    { label: 'Orders', path: '/orders', icon: Package },
    { label: 'Profile', path: '/profile', icon: User },
  ];

  if (location.pathname.startsWith('/admin') || location.pathname.startsWith('/vendor')) {
    return null;
  }

  return (
    <nav
      aria-label="Mobile Navigation"
      className="jp-hide-typing fixed bottom-0 left-0 right-0 z-50 bg-[#FFF8F5] border-t border-[#F3D5D0] md:hidden shadow-[0_-4px_16px_rgba(196,92,106,0.12)]"
      // Clear of the phone's gesture bar (index.html sets --jp-bottom-safe, larger in the app).
      style={{ paddingBottom: 'var(--jp-bottom-safe, max(4px, env(safe-area-inset-bottom)))' }}
    >
      <div className="h-[58px] flex items-center justify-around px-1">
        {navItems.map((item) => {
          const isActive = item.path === '/' ? location.pathname === '/' : location.pathname.startsWith(item.path);
          const badge = item.label === 'Shop' ? cartCount : item.label === 'Wishlist' ? wishlistCount : 0;
          const Icon = item.icon;
          return (
            <Link
              key={item.label}
              to={item.path}
              className={`flex flex-col items-center justify-center relative flex-1 h-full gap-0.5 ${
                isActive ? 'text-[#6F241D]' : 'text-[#B08980]'
              }`}
            >
              <div
                className={`relative inline-flex items-center justify-center w-8 h-8 rounded-full ${
                  isActive ? 'bg-[#F8D0C8]' : ''
                }`}
              >
                <Icon size={20} strokeWidth={isActive ? 2.5 : 2} />
                {badge > 0 && (
                  <span className="absolute -top-0.5 -right-1 bg-[#6F241D] text-white text-[9px] font-bold min-w-[16px] h-4 px-1 rounded-full flex items-center justify-center border border-white">
                    {badge > 9 ? '9+' : badge}
                  </span>
                )}
              </div>
              <span
                className={`font-body text-[10px] leading-none tracking-tight ${
                  isActive ? 'font-semibold' : 'font-medium'
                }`}
              >
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};

export default BottomNavigation;
