import { useEffect, useState } from 'react';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/**
 * Synchronous initial value used by the hook's first render (before effects run).
 * Exported so the first-paint value is directly testable, independent of the
 * post-mount effect that keeps it in sync.
 */
export function readInitialReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/**
 * Single source of truth for `prefers-reduced-motion`, shared by the three apps.
 * Returns a boolean that stays reactive to the media query and is safe in
 * environments without `matchMedia` (SSR / tests), where it defaults to false.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(readInitialReducedMotion);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(REDUCED_MOTION_QUERY);
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  return reduced;
}
