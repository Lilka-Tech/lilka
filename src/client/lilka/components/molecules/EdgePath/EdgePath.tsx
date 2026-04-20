export interface EdgePathBox {
  w: number;
  h: number;
}

export interface EdgePathProps {
  from: { x: number; y: number };
  to: { x: number; y: number };
  fromBox?: EdgePathBox;
  toBox?: EdgePathBox;
  accent?: boolean;
}

const DEFAULT_BOX: EdgePathBox = { w: 200, h: 60 };

/**
 * EdgePath — cubic Bezier `<path>` from the right-port of `from` to the
 * left-port of `to`. Always rendered inside a parent `<svg>`.
 *
 * Mirrors mock `EdgePath` (flow-editor.jsx:104-118).
 */
export function EdgePath({ from, to, fromBox = DEFAULT_BOX, toBox = DEFAULT_BOX, accent = false }: EdgePathProps) {
  const x1 = from.x + (fromBox.w || DEFAULT_BOX.w);
  const y1 = from.y + (fromBox.h || DEFAULT_BOX.h) / 2;
  const x2 = to.x;
  const y2 = to.y + (toBox.h || DEFAULT_BOX.h) / 2;
  const dx = Math.max(40, (x2 - x1) / 2);
  const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  const stroke = accent ? 'var(--lk-accent)' : 'var(--lk-border-strong)';
  const width = accent ? 2 : 1.5;
  return (
    <g>
      <path d={d} fill="none" stroke={stroke} strokeWidth={width} />
      <circle cx={x2} cy={y2} r={2.5} fill={stroke} />
    </g>
  );
}
