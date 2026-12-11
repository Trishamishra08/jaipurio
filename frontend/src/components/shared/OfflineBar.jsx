import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

/**
 * In Jaipurio colours, at the top of the screen while the phone/computer is offline; gone when the
 * connection is back (QA 11 Dec 2026: the app showed a purple toast and a white "page not available").
 * The app's own start-up screen without internet is drawn by the app (see the notes for its developer).
 */
const OfflineBar = () => {
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const [back, setBack] = useState(false);

  useEffect(() => {
    let t;
    const down = () => {
      setOffline(true);
      setBack(false);
    };
    const up = () => {
      setOffline(false);
      setBack(true);
      clearTimeout(t);
      t = setTimeout(() => setBack(false), 2500);
    };
    window.addEventListener('offline', down);
    window.addEventListener('online', up);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', up);
      clearTimeout(t);
    };
  }, []);

  if (!offline && !back) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed top-0 inset-x-0 z-[2000] flex items-center justify-center gap-2 px-4 py-2 text-[12px] font-semibold text-white ${offline ? 'bg-[#6F241D]' : 'bg-[#2E7D32]'}`}
      style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
    >
      {offline ? (
        <>
          <WifiOff size={14} /> No internet connection. We will reconnect when you are back online.
          <button type="button" onClick={() => window.location.reload()} className="ml-1 underline">Retry</button>
        </>
      ) : (
        'Back online'
      )}
    </div>
  );
};

export default OfflineBar;
