import { useCallback, useRef } from 'react';

export function useDebouncedCallback<TArgs extends unknown[]>(callback: (...args: TArgs) => void, delay = 800): (...args: TArgs) => void {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  return useCallback(
    (...args: TArgs) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => callback(...args), delay);
    },
    [callback, delay],
  );
}
