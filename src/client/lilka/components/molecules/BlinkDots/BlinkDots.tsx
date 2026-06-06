import { useEffect, useState } from 'react';

/**
 * BlinkDots — `.`, `..`, `...` cycling every 400ms.
 * Mirrors mock `BlinkDots` (execution.jsx:209-213).
 */
export function BlinkDots({ label = 'Carregando' }: { label?: string }) {
  const [n, setN] = useState(1);
  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setN(3);
      return;
    }
    const id = setInterval(() => setN((x) => (x % 3) + 1), 400);
    return () => clearInterval(id);
  }, []);
  return (
    <span role="status" title={label.trim() || 'Carregando'}>
      <span className="sr-only">{label.trim() || 'Carregando'}</span>
      <span aria-hidden="true">{'.'.repeat(n)}</span>
    </span>
  );
}
