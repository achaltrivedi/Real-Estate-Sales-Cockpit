'use client';

import { useEffect } from 'react';

const SELECTOR = '.reveal:not(.is-in), .reveal-img:not(.is-in)';

/**
 * Adds `is-in` to every `.reveal` / `.reveal-img` element as it scrolls into view (once). Elements mounted later
 * (sections that render after data loads, layouts that switch at a breakpoint) are picked up as they appear.
 */
export function useReveal(deps: unknown[] = []) {
  useEffect(() => {
    if (!('IntersectionObserver' in window)) {
      document.querySelectorAll(SELECTOR).forEach((e) => e.classList.add('is-in'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((en) => {
          if (en.isIntersecting) {
            en.target.classList.add('is-in');
            io.unobserve(en.target);
          }
        }),
      { rootMargin: '0px 0px -10% 0px', threshold: 0.12 },
    );
    const scan = () => document.querySelectorAll(SELECTOR).forEach((e) => io.observe(e));
    scan();
    let queued = 0;
    const mo = new MutationObserver(() => {
      if (!queued) queued = requestAnimationFrame(() => ((queued = 0), scan()));
    });
    mo.observe(document.querySelector('main') ?? document.body, { childList: true, subtree: true });
    return () => {
      io.disconnect();
      mo.disconnect();
      cancelAnimationFrame(queued);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
