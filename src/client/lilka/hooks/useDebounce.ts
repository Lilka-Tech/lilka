import { useCallback, useEffect, useRef, useState } from 'react';

export function useDebouncedCallback<TArgs extends unknown[]>(callback: (...args: TArgs) => void, delay = 800): (...args: TArgs) => void {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  return useCallback(
    (...args: TArgs) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => callback(...args), delay);
    },
    [callback, delay],
  );
}

/**
 * Returns a trailing-debounced copy of `value`. The first value is adopted
 * immediately (so dependent UI never starts empty); subsequent changes only
 * apply after `delay` ms of quiet, so rapidly-changing inputs settle on their
 * latest value instead of thrashing. Pass `immediatePredicate` to let specific
 * values bypass the debounce (e.g. a terminal state that should show at once).
 */
export function useDebouncedValue<T>(value: T, delay = 600, immediatePredicate?: (value: T) => boolean): T {
  const [debounced, setDebounced] = useState(value);
  const hasValueRef = useRef(false);

  useEffect(() => {
    // Adopt the very first value and any bypass values synchronously.
    if (!hasValueRef.current || (immediatePredicate?.(value) ?? false)) {
      hasValueRef.current = true;
      setDebounced(value);
      return;
    }
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay, immediatePredicate]);

  return debounced;
}
