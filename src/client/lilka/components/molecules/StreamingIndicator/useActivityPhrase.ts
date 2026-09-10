import { useEffect, useRef, useState } from 'react';

export const ACTIVITY_ROTATION_MS = 12_000;
/**
 * Rotates through activity phrases on a fixed timer. Rotation is independent of
 * motion preference: reduced motion only removes the visual shimmer/crossfade
 * (handled in CSS), never the timed phrase change. The visible phrase resets
 * whenever the run changes or the phrase set itself changes (e.g. a new phase),
 * so a phase transition is reflected immediately rather than on the next tick.
 */
export function useActivityPhrase(phrases: string[], runKey: string | undefined): string {
  const latest = useRef(phrases);
  latest.current = phrases;
  const [phrase, setPhrase] = useState(phrases[0] ?? '');
  const resetKey = `${runKey ?? ''}\u0000${phrases.join('\u0000')}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: resetKey encodes runKey and the phrase set; a new run or new phrases restart the timer and reset the visible phrase.
  useEffect(() => {
    let index = 0;
    setPhrase(latest.current[0] ?? '');
    const timer = setInterval(() => {
      const values = latest.current;
      if (!values.length) return;
      index = (index + 1) % values.length;
      setPhrase(values[index]);
    }, ACTIVITY_ROTATION_MS);
    return () => clearInterval(timer);
  }, [resetKey]);
  return phrase;
}
