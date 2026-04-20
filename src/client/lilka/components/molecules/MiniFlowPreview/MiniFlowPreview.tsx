export interface MiniFlowPreviewProps {
  agentsCount: number;
}

const VIEW_W = 180;
const VIEW_H = 40;
const PAD_X = 12;

/**
 * MiniFlowPreview — compact SVG decoration of an agency flow for marketplace
 * cards. Mirrors mock `MiniFlowPreview` (marketplace.jsx:114-129).
 */
export function MiniFlowPreview({ agentsCount }: MiniFlowPreviewProps) {
  const safeCount = Math.max(1, agentsCount);
  const nodes = Array.from({ length: safeCount }, (_, i) => i);
  const usableW = VIEW_W - PAD_X * 2;
  const stepX = safeCount === 1 ? 0 : usableW / (safeCount - 1);

  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      width="100%"
      height={VIEW_H}
      style={{ display: 'block' }}
      role="img"
      aria-label={`Preview do flow com ${safeCount} agentes`}
    >
      <title>Preview do flow com {safeCount} agentes</title>
      {nodes.map((i) => {
        const isPar = safeCount >= 4 && (i === 1 || i === 2);
        const x = PAD_X + i * stepX;
        const y = isPar ? (i === 1 ? 12 : 28) : 20;
        const prevX = PAD_X + (i - 1) * stepX;
        const prevY = i === 1 ? 20 : y;
        const colorL = 0.55 + i * 0.04;
        const colorH = 230 + i * 30;
        return (
          <g key={i}>
            {i > 0 && <line x1={prevX} y1={prevY} x2={x - 5} y2={y} stroke="var(--lk-border-strong)" strokeWidth={1} />}
            <circle cx={x} cy={y} r={5} fill={`oklch(${colorL} 0.14 ${colorH})`} />
          </g>
        );
      })}
    </svg>
  );
}
