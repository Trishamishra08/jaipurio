import React, { useEffect } from 'react';
import { LogOut } from 'lucide-react';

/**
 * "Do you really want to log out?" — shown before a customer is signed out, so a
 * stray tap on Log out (easy in the app) does not end the session.
 */
const ConfirmLogoutDialog = ({ open, onCancel, onConfirm }) => {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[1100] flex items-end sm:items-center justify-center bg-black/45 px-4 pb-6 sm:pb-0"
      onClick={onCancel}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="logout-title"
        className="w-full max-w-sm bg-white rounded-2xl shadow-2xl p-5 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto w-11 h-11 rounded-full bg-[#FDF0EC] text-[#8B2E1E] flex items-center justify-center">
          <LogOut size={20} />
        </div>
        <h2 id="logout-title" className="mt-3 font-playfair text-lg font-semibold text-[#3F261B]">
          Log out?
        </h2>
        <p className="mt-1 font-dm text-[13px] text-[#806653]">Do you really want to log out of Jaipurio?</p>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="py-2.5 rounded-xl border border-[#E8E2D9] font-dm text-[13px] font-semibold text-[#3F261B] hover:bg-[#FAF6F0]"
            autoFocus
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="py-2.5 rounded-xl bg-[#6F241D] hover:bg-[#8B2E3A] font-dm text-[13px] font-semibold text-white"
          >
            Log out
          </button>
        </div>
      </div>
    </div>
  );
};

export default ConfirmLogoutDialog;
