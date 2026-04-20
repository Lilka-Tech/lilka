import { useCallback, useEffect, useRef, useState } from 'react';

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
  const [isUserAtTop, setIsUserAtTop] = useState(false);

  const scrollToBottom = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;

    programmaticScroll.current = true;
    el.scrollTop = el.scrollHeight;

    requestAnimationFrame(() => {
      programmaticScroll.current = false;
      lastScrollTop.current = el.scrollTop;
      userScrolledUp.current = false;
      setIsUserAtTop(false);
    });
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleScroll = () => {
      if (programmaticScroll.current) return;

      const { scrollTop, scrollHeight, clientHeight } = el;
      const atBottom = scrollHeight - scrollTop - clientHeight < BOTTOM_THRESHOLD;

      if (scrollTop < lastScrollTop.current && !atBottom) {
        userScrolledUp.current = true;
        setIsUserAtTop(true);
      } else if (atBottom) {
        userScrolledUp.current = false;
        setIsUserAtTop(false);
      }

      lastScrollTop.current = scrollTop;
    };

    el.addEventListener('scroll', handleScroll, { passive: true });
    return () => el.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || userScrolledUp.current) return;

    programmaticScroll.current = true;
    el.scrollTop = el.scrollHeight;

    requestAnimationFrame(() => {
      programmaticScroll.current = false;
      lastScrollTop.current = el.scrollTop;
    });
  }, [...deps]);

  return { containerRef, endRef, isUserAtTop, scrollToBottom };
}
