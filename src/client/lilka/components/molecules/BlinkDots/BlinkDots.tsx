import { useEffect, useState } from 'react';

/**
 * BlinkDots — `.`, `..`, `...` cycling every 400ms.
 * Mirrors mock `BlinkDots` (execution.jsx:209-213).
 */
export function BlinkDots() {
  const [n, setN] = useState(1);
  useEffect(() => {
    const id = setInterval(() => setN((x) => (x % 3) + 1), 400);
    return () => clearInterval(id);
  }, []);
  return <span>{'.'.repeat(n)}</span>;
}
