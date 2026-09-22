import { useEffect, useMemo, useRef, useState } from 'react';

/**
 * The core visual argument of the page: scattered modules find alignment and settle into a
 * coherent grid — intent → exploration → alignment → system. This is the one orchestrated,
 * non-user-triggered motion on the page (the frontend-design guidance: spend motion once).
 *
 * It is a plain SVG animation driven by CSS, so it stays light and needs no WebGL. When motion
 * is reduced it renders the final, resolved grid directly — the same picture, held still.
 */

type Cell = { id: string; col: number; row: number; fromX: number; fromY: number; delay: number };

const COLS = 4;
const ROWS = 4;
const GAP = 15;
const SIZE = 30;
const PAD = 8;

/** Deterministic pseudo-random so server and client render the same scattered start. */
function seeded(index: number) {
  const x = Math.sin(index * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function buildCells(): Cell[] {
  const cells: Cell[] = [];
  let i = 0;
  for (let row = 0; row < ROWS; row += 1) {
    for (let col = 0; col < COLS; col += 1) {
      const spread = 96;
      const fromX = (seeded(i) - 0.5) * spread;
      const fromY = (seeded(i + 100) - 0.5) * spread;
      const delay = seeded(i + 200) * 420;
      cells.push({ id: `${col}-${row}`, col, row, fromX, fromY, delay });
      i += 1;
    }
  }
  return cells;
}

export function ModuleField({ reduced }: { reduced: boolean }) {
  const cells = useMemo(buildCells, []);
  const host = useRef<HTMLDivElement>(null);
  const [settled, setSettled] = useState(reduced);

  useEffect(() => {
    if (reduced) {
      setSettled(true);
      return;
    }
    // Kick off the scatter → grid resolution shortly after mount so the entrance reads as one
    // deliberate moment rather than a flash on first paint.
    const timer = window.setTimeout(() => setSettled(true), 120);
    return () => window.clearTimeout(timer);
  }, [reduced]);

  const width = COLS * SIZE + (COLS - 1) * GAP + PAD * 2;
  const height = ROWS * SIZE + (ROWS - 1) * GAP + PAD * 2;

  return (
    <div ref={host} className={`module-field${settled ? ' is-settled' : ''}`} aria-hidden="true">
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height="100%" role="presentation" focusable="false">
        <title>Modules aligning into a system</title>
        {cells.map((cell) => {
          const x = PAD + cell.col * (SIZE + GAP);
          const y = PAD + cell.row * (SIZE + GAP);
          // The final grid highlights a small diagonal to hint at an emergent structure (the "L").
          const isKey = (cell.col === 1 && cell.row === 2) || (cell.col === 1 && cell.row === 3) || (cell.col === 2 && cell.row === 3);
          return (
            <rect
              key={cell.id}
              className={`module-cell${isKey ? ' is-key' : ''}`}
              x={x}
              y={y}
              width={SIZE}
              height={SIZE}
              rx={3}
              style={
                reduced
                  ? undefined
                  : ({
                      // Custom props consumed by landing.css to run the settle transition.
                      '--from-x': `${cell.fromX}px`,
                      '--from-y': `${cell.fromY}px`,
                      '--delay': `${cell.delay}ms`,
                    } as React.CSSProperties)
              }
            />
          );
        })}
      </svg>
    </div>
  );
}
