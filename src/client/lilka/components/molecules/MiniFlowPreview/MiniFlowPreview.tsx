import { useId } from 'react';

export interface MiniFlowPreviewProps {
  agentsCount: number;
}

const VIEW_W = 260;
const VIEW_H = 86;
const MAX_PREVIEW_AGENTS = 5;

type PreviewNode = {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  tone: 'terminal' | 'agent' | 'review';
};

type PreviewEdge = {
  from: string;
  to: string;
};

const svgStyle = {
  display: 'block',
  width: '100%',
  maxWidth: '100%',
  minWidth: 0,
  height: VIEW_H,
} as const;

/**
 * MiniFlowPreview - compact SVG decoration of an agency flow for marketplace
 * cards. Mirrors mock `MiniFlowPreview` (marketplace.jsx:114-129).
 */
export function MiniFlowPreview({ agentsCount }: MiniFlowPreviewProps) {
  const svgId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const titleId = `${svgId}-title`;
  const descId = `${svgId}-desc`;
  const markerId = `${svgId}-marker`;
  const safeCount = normalizeAgentsCount(agentsCount);
  const { nodes, edges } = buildPreview(safeCount);
  const centerById = new Map(nodes.map((node) => [node.id, { x: node.x + node.w / 2, y: node.y + node.h / 2 }]));
  const agentLabel = safeCount === 0 ? 'sem agentes' : safeCount === 1 ? '1 agente' : `${safeCount} agentes`;

  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      width="100%"
      height={VIEW_H}
      preserveAspectRatio="xMidYMid meet"
      style={svgStyle}
      role="img"
      aria-labelledby={`${titleId} ${descId}`}
    >
      <title id={titleId}>Preview do fluxo da agência</title>
      <desc id={descId}>
        {safeCount === 0
          ? 'Fluxo público sem agentes configurados, conectando início e fim.'
          : `Fluxo público com ${agentLabel}, início, etapas intermediárias e revisão final.`}
      </desc>
      <defs>
        <marker id={markerId} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto" markerUnits="strokeWidth">
          <path d="M0,0 L6,3 L0,6 Z" fill="var(--lk-fg-4)" />
        </marker>
      </defs>
      {edges.map((edge) => {
        const from = centerById.get(edge.from);
        const to = centerById.get(edge.to);
        if (!from || !to) return null;
        const midX = (from.x + to.x) / 2;
        return (
          <path
            key={`${edge.from}-${edge.to}`}
            d={`M ${from.x + 18} ${from.y} C ${midX} ${from.y}, ${midX} ${to.y}, ${to.x - 22} ${to.y}`}
            fill="none"
            stroke="var(--lk-fg-4)"
            strokeWidth={1.2}
            strokeLinecap="round"
            markerEnd={`url(#${markerId})`}
          />
        );
      })}
      {nodes.map((node) => {
        const isTerminal = node.tone === 'terminal';
        return (
          <g key={node.id} aria-label={node.label}>
            <rect
              x={node.x}
              y={node.y}
              width={node.w}
              height={node.h}
              rx={isTerminal ? 999 : 6}
              fill={isTerminal ? 'var(--lk-bg)' : node.tone === 'review' ? 'var(--lk-accent-soft)' : 'var(--lk-panel)'}
              stroke={node.tone === 'review' ? 'var(--lk-accent)' : 'var(--lk-border-strong)'}
              strokeWidth={1}
            />
            {!isTerminal && <circle cx={node.x + 11} cy={node.y + node.h / 2} r={4} fill="var(--lk-accent)" />}
            <text
              x={isTerminal ? node.x + node.w / 2 : node.x + 20}
              y={node.y + node.h / 2 + 3.8}
              textAnchor={isTerminal ? 'middle' : 'start'}
              fill={isTerminal ? 'var(--lk-fg-3)' : 'var(--lk-fg)'}
              fontSize={8.5}
              fontWeight={isTerminal ? 600 : 500}
              fontFamily="var(--lk-ff-mono)"
              pointerEvents="none"
            >
              {node.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function normalizeAgentsCount(agentsCount: number): number {
  if (!Number.isFinite(agentsCount)) return 0;
  return Math.max(0, Math.min(Math.floor(agentsCount), MAX_PREVIEW_AGENTS));
}

function buildPreview(count: number): { nodes: PreviewNode[]; edges: PreviewEdge[] } {
  if (count >= 4) {
    return {
      nodes: [
        { id: 'start', label: 'START', x: 8, y: 33, w: 42, h: 20, tone: 'terminal' },
        { id: 'brief', label: 'Brief', x: 66, y: 33, w: 54, h: 20, tone: 'agent' },
        { id: 'research', label: 'Research', x: 136, y: 10, w: 64, h: 22, tone: 'agent' },
        { id: 'draft', label: 'Draft', x: 136, y: 54, w: 64, h: 22, tone: 'agent' },
        { id: 'review', label: 'Review', x: 210, y: 33, w: 42, h: 20, tone: 'review' },
      ],
      edges: [
        { from: 'start', to: 'brief' },
        { from: 'brief', to: 'research' },
        { from: 'brief', to: 'draft' },
        { from: 'research', to: 'review' },
        { from: 'draft', to: 'review' },
      ],
    };
  }

  if (count === 0) {
    return {
      nodes: [
        { id: 'start', label: 'START', x: 62, y: 33, w: 42, h: 20, tone: 'terminal' },
        { id: 'end', label: 'END', x: 156, y: 33, w: 42, h: 20, tone: 'terminal' },
      ],
      edges: [{ from: 'start', to: 'end' }],
    };
  }

  const labels = ['Brief', 'Agent', 'Review'];
  const nodes: PreviewNode[] = [{ id: 'start', label: 'START', x: 8, y: 33, w: 42, h: 20, tone: 'terminal' }];
  for (let i = 0; i < count; i += 1) {
    const centerX = 82 + i * 50;
    nodes.push({
      id: `step-${i}`,
      label: labels[i] ?? `A${i + 1}`,
      x: centerX - 22,
      y: 32,
      w: 44,
      h: 22,
      tone: i === count - 1 && count > 1 ? 'review' : 'agent',
    });
  }
  nodes.push({ id: 'end', label: 'END', x: 218, y: 33, w: 34, h: 20, tone: 'terminal' });

  const ordered = nodes.map((node) => node.id);
  const edges = ordered.slice(1).map((to, index) => ({ from: ordered[index] ?? 'start', to }));
  return { nodes, edges };
}
