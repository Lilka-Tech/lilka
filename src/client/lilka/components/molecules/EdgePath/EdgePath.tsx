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
  const fromW = fromBox.w || DEFAULT_BOX.w;
  const fromH = fromBox.h || DEFAULT_BOX.h;
  const toW = toBox.w || DEFAULT_BOX.w;
  const toH = toBox.h || DEFAULT_BOX.h;
  const targetBelow = to.y >= from.y + fromH + 16;
  const x1 = targetBelow ? from.x + fromW / 2 : from.x + fromW;
  const y1 = targetBelow ? from.y + fromH : from.y + fromH / 2;
  const x2 = targetBelow ? to.x + toW / 2 : to.x;
  const y2 = targetBelow ? to.y : to.y + toH / 2;
  const d = targetBelow
    ? `M ${x1} ${y1} C ${x1} ${y1 + Math.max(40, (y2 - y1) / 2)}, ${x2} ${y2 - Math.max(40, (y2 - y1) / 2)}, ${x2} ${y2}`
    : `M ${x1} ${y1} C ${x1 + Math.max(40, (x2 - x1) / 2)} ${y1}, ${x2 - Math.max(40, (x2 - x1) / 2)} ${y2}, ${x2} ${y2}`;
  const stroke = accent ? 'var(--lk-accent)' : 'var(--lk-border-strong)';
  const width = accent ? 2.4 : 1.5;
  return (
    <g opacity={accent ? 1 : 0.74}>
      <path d={d} fill="none" stroke={stroke} strokeWidth={width} strokeLinecap="round" />
      <circle cx={x2} cy={y2} r={accent ? 3.5 : 2.5} fill={stroke} />
    </g>
  );
}
