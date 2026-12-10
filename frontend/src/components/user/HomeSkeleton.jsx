import React from 'react';

/**
 * Shown on the home page until its real settings, categories and products are known,
 * in the same shapes as the real sections (hero, category circles, offer tiles, a rail),
 * so the page never draws placeholder data that changes a moment later.
 */
const Bar = ({ className = '' }) => <div className={`bg-[#F1E7E2] rounded-md ${className}`} />;

const Heading = () => (
  <div className="flex items-center justify-center gap-3 mb-3 px-1">
    <div className="flex-1 h-px bg-[#EFE3DC]" />
    <Bar className="h-5 w-40" />
    <div className="flex-1 h-px bg-[#EFE3DC]" />
  </div>
);

const HomeSkeleton = ({ hero = false }) => (
  <div className="animate-pulse" role="status" aria-label="Loading">
    {/* Hero banner, only when the admin has it switched on */}
    {hero && (
      <div className="site-container pt-2">
        <Bar className="w-full aspect-[16/9] md:aspect-[16/5] rounded-2xl" />
      </div>
    )}

    {/* Shop by Category */}
    <section className="site-container pt-4">
      <Heading />
      <div className="flex gap-3 overflow-hidden md:justify-center md:gap-6">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex flex-col items-center shrink-0 w-[72px] sm:w-[80px]">
            <div className="w-[68px] h-[68px] sm:w-[76px] sm:h-[76px] rounded-full bg-[#F1E7E2]" />
            <Bar className="h-2.5 w-12 mt-2" />
          </div>
        ))}
      </div>
    </section>

    {/* Today's Offers */}
    <section className="site-container pt-6">
      <Heading />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className={`rounded-2xl border border-[#F3E6E1] p-3 ${i > 1 ? 'hidden md:block' : ''}`}>
            <Bar className="h-4 w-3/4 mb-2" />
            <Bar className="h-4 w-1/2 mb-3" />
            <Bar className="w-full aspect-square rounded-xl mb-2" />
            <Bar className="h-3 w-2/3 mb-1.5" />
            <Bar className="h-3 w-1/3" />
          </div>
        ))}
      </div>
    </section>

    {/* A product rail */}
    <section className="site-container pt-6 pb-6">
      <Heading />
      <div className="flex gap-3 overflow-hidden">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="shrink-0 w-[44%] sm:w-[30%] md:w-[18%]">
            <Bar className="w-full aspect-square rounded-xl mb-2" />
            <Bar className="h-3 w-3/4 mb-1.5" />
            <Bar className="h-3 w-1/3" />
          </div>
        ))}
      </div>
    </section>
  </div>
);

export default HomeSkeleton;
