import { useEffect, useRef, useState } from 'react';

export const ACTIVITY_ROTATION_MS = 12_000;
/** Decorative candidates coalesce. Observed state is rendered separately without delay. */
export function useActivityPhrase(phrases: string[], runKey: string | undefined, reducedMotion: boolean): string {
  const latest = useRef(phrases);
  latest.current = phrases;
  const [phrase, setPhrase] = useState(phrases[0] ?? '');
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new run restarts its phrase timer even when phrases are identical.
  useEffect(() => {
    let index = 0;
    setPhrase(latest.current[0] ?? '');
    if (reducedMotion) return;
    const timer = setInterval(() => {
      const values = latest.current;
      if (!values.length) return;
      index = (index + 1) % values.length;
      setPhrase(values[index]);
    }, ACTIVITY_ROTATION_MS);
    return () => clearInterval(timer);
  }, [runKey, reducedMotion]);
  return phrase;
}
