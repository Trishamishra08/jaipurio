import { useLayoutEffect } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

/**
 * Every newly opened page starts at the top (a menu link, bottom tab, product
 * card...). Back/forward (POP) is left alone so the browser can return the
 * visitor to where they were on the previous page.
 */
const ScrollToTop = () => {
  const { pathname } = useLocation();
  const navType = useNavigationType();

  useLayoutEffect(() => {
    if (navType === "POP") return;
    if (window.lenis) {
      window.lenis.scrollTo(0, { immediate: true });
    } else {
      // "instant": the site sets scroll-behavior: smooth, which would otherwise animate the jump.
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  }, [pathname, navType]);

  return null;
};

export default ScrollToTop;
