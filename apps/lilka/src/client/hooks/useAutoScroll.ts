import { useEffect, useRef } from 'react';

const BOTTOM_THRESHOLD = 80;

/**
 * Auto-scroll that pauses when the user scrolls up, and resumes when they scroll back to the bottom.
 * Attaches directly to the scrollable container — no sentinel element needed.
 */
export function useAutoScroll(deps: unknown[]) {
  const containerRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const userScrolledUp = useRef(false);
  const lastScrollTop = useRef(0);
  const programmaticScroll = useRef(false);

  // Detect user scroll direction
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleScroll = () => {
      // Ignore scroll events caused by our own scrollTop assignment
      if (programmaticScroll.current) return;

      const { scrollTop, scrollHeight, clientHeight } = el;
      const atBottom = scrollHeight - scrollTop - clientHeight < BOTTOM_THRESHOLD;

      if (scrollTop < lastScrollTop.current && !atBottom) {
        // User scrolled UP
        userScrolledUp.current = true;
      } else if (atBottom) {
        // User scrolled back to bottom
        userScrolledUp.current = false;
      }

      lastScrollTop.current = scrollTop;
    };

    el.addEventListener('scroll', handleScroll, { passive: true });
    return () => el.removeEventListener('scroll', handleScroll);
  }, []);

  // Auto-scroll on content changes, unless user scrolled up
  // biome-ignore lint/correctness/useExhaustiveDependencies: intentional dependency on caller-provided deps
  useEffect(() => {
    const el = containerRef.current;
    if (!el || userScrolledUp.current) return;

    programmaticScroll.current = true;
    el.scrollTop = el.scrollHeight;

    // Allow a frame for the scroll to settle before re-enabling detection
    requestAnimationFrame(() => {
      programmaticScroll.current = false;
      lastScrollTop.current = el.scrollTop;
    });
  }, deps);

  return { containerRef, endRef };
}
