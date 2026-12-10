import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { mediaUrl } from '../../data/cloudinaryMedia';

const HEROES = ['/login_hero_1.webp', '/login_hero_2.webp'];

/**
 * Shared Pink-City shell for login + signup.
 */
/** `compact` (sign-up): shorter photo and logo so the longer form fits a phone screen without scrolling. */
const AuthFrame = ({ children, compact = false }) => {
  const [slide, setSlide] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setSlide((s) => (s + 1) % HEROES.length), 3500);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="fixed inset-0 z-[999] w-full h-[100dvh] bg-[#F8E6E4] font-body overflow-hidden">
      <div className="flex flex-col h-full w-full max-w-lg mx-auto md:max-w-none md:flex-row relative">
        <div className={`relative w-full md:w-[48%] lg:w-[52%] ${compact ? 'h-[24vh] sm:h-[28vh]' : 'h-[32vh] sm:h-[34vh]'} md:h-full shrink-0 overflow-hidden bg-[#E8B8B0]`}>
          <AnimatePresence mode="wait">
            <motion.img
              key={HEROES[slide]}
              src={HEROES[slide]}
              alt=""
              // Fade only: growing each photo from 104% to 100% looked like the app zooming
              // each time it opened on the login screen (QA, 10 Dec 2026).
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.7, ease: 'easeOut' }}
              className="absolute inset-0 w-full h-full object-cover object-[center_38%]"
              draggable={false}
            />
          </AnimatePresence>

          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex gap-1.5 md:bottom-8">
            {HEROES.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setSlide(i)}
                className={`rounded-full transition-all ${
                  slide === i ? 'w-5 h-1.5 bg-[#6F241D]' : 'w-1.5 h-1.5 bg-white/80'
                }`}
                aria-label={`Slide ${i + 1}`}
              />
            ))}
          </div>
        </div>

        <div className="flex-1 relative z-20 -mt-6 md:mt-0 min-h-0">
          <div className="h-full rounded-t-[32px] md:rounded-none bg-[#FFF8F5] shadow-[0_-10px_28px_rgba(196,92,106,0.12)] md:shadow-none overflow-y-auto">
            <div className={`px-5 ${compact ? 'pt-4 pb-4' : 'pt-6 pb-8'} sm:px-8 md:px-10 md:pt-12 lg:pt-16 max-w-md mx-auto w-full`}>
              {/* Logo on its own (transparent PNG, no box) with clear space above the heading. */}
              <div className={`flex justify-center md:justify-start ${compact ? 'mb-3' : 'mb-5'} md:mb-6`}>
                <img
                  src={mediaUrl('/jaipurio_logo_trim.png')}
                  alt="Jaipurio"
                  className={`${compact ? 'h-12' : 'h-16'} md:h-[72px] w-auto object-contain select-none`}
                  draggable={false}
                />
              </div>
              {children}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AuthFrame;
