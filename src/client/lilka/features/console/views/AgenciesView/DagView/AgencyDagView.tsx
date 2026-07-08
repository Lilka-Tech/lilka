import type { CSSProperties } from 'react';
import { useMemo } from 'react';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';

export interface AgencyDagViewProps {
  steps: StepResponse[];
  activeStepId?: string | null;
  onStepClick?: (stepId: string) => void;
}

interface LayoutNode {
  id: string;
  x: number;
  y: number;
  step: StepResponse;
}

interface Edge {
  from: LayoutNode;
  to: LayoutNode;
}

const NODE_W = 160;
const NODE_H = 48;
const GAP_Y = 80;
const GAP_X = 20;
const GAP_Y_CHILDREN = GAP_Y;

function layoutNodes(steps: StepResponse[]): { nodes: LayoutNode[]; edges: Edge[] } {
  const sorted = [...steps].sort((a, b) => a.order - b.order);
  const roots = sorted.filter((s) => !s.parentId);
  const nodes: LayoutNode[] = [];
  const edges: Edge[] = [];
  const childrenByRoot = new Map<string, LayoutNode[]>();

  let y = 0;
  for (let ri = 0; ri < roots.length; ri++) {
    const root = roots[ri];
    const children = sorted.filter((s) => s.parentId === root.id);
    const rootNode: LayoutNode = { id: root.id, x: 0, y, step: root };

    if (children.length > 0) {
      const totalW = children.length * NODE_W + (children.length - 1) * GAP_X;
      const startX = -(totalW - NODE_W) / 2;
      nodes.push(rootNode);
      y += GAP_Y_CHILDREN;

      const childNodes: LayoutNode[] = [];
      for (let i = 0; i < children.length; i++) {
        const child = children[i];
        const childNode: LayoutNode = { id: child.id, x: startX + i * (NODE_W + GAP_X), y, step: child };
        nodes.push(childNode);
        childNodes.push(childNode);
        edges.push({ from: rootNode, to: childNode });
      }
      childrenByRoot.set(root.id, childNodes);
    } else {
      nodes.push(rootNode);
    }

    // Fan-in edges: previous root's children (or previous root itself) → this root
    if (ri > 0) {
      const prevRoot = roots[ri - 1];
      const prevChildren = childrenByRoot.get(prevRoot.id);
      if (prevChildren && prevChildren.length > 0) {
        for (const child of prevChildren) {
          edges.push({ from: child, to: rootNode });
        }
      } else {
        const prevRootNode = nodes.find((n) => n.id === prevRoot.id);
        if (prevRootNode) {
          edges.push({ from: prevRootNode, to: rootNode });
        }
      }
    }

    y += GAP_Y;
  }

  return { nodes, edges };
}

const containerStyle: CSSProperties = {
  width: '100%',
  height: '100%',
  overflow: 'auto',
  position: 'relative',
};

const nodeStyle = (active: boolean): CSSProperties => ({
  position: 'absolute',
  width: NODE_W,
  height: NODE_H,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: 'var(--lk-r-md, 8px)',
  background: 'var(--lk-panel)',
  border: `2px solid ${active ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
  color: 'var(--lk-fg)',
  fontSize: 12,
  fontWeight: 500,
  cursor: 'pointer',
  userSelect: 'none',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  padding: '0 8px',
  boxSizing: 'border-box',
});

export function AgencyDagView({ steps, activeStepId, onStepClick }: AgencyDagViewProps) {
  const { nodes, edges } = useMemo(() => layoutNodes(steps), [steps]);

  const minX = Math.min(...nodes.map((n) => n.x), 0);
  const maxX = Math.max(...nodes.map((n) => n.x + NODE_W), NODE_W);
  const maxY = Math.max(...nodes.map((n) => n.y + NODE_H), NODE_H);
  const offsetX = -minX + 40;
  const svgW = maxX - minX + 80;
  const svgH = maxY + 40;

  return (
    <div style={containerStyle}>
      <div style={{ position: 'relative', width: svgW, height: svgH, margin: '20px auto' }}>
        <svg aria-hidden="true" style={{ position: 'absolute', inset: 0, width: svgW, height: svgH, pointerEvents: 'none' }}>
          {edges.map((e) => {
            const x1 = e.from.x + offsetX + NODE_W / 2;
            const y1 = e.from.y + NODE_H;
            const x2 = e.to.x + offsetX + NODE_W / 2;
            const y2 = e.to.y;
            return (
              <path
                key={`${e.from.id}-${e.to.id}`}
                d={`M${x1},${y1} C${x1},${y1 + 20} ${x2},${y2 - 20} ${x2},${y2}`}
                fill="none"
                stroke="var(--lk-border)"
                strokeWidth={1.5}
              />
            );
          })}
        </svg>
        {nodes.map((n) => (
          <button
            type="button"
            key={n.id}
            style={{ ...nodeStyle(n.id === activeStepId), left: n.x + offsetX, top: n.y, font: 'inherit', textAlign: 'left', cursor: 'pointer' }}
            onClick={() => onStepClick?.(n.id)}
            title={n.step.name}
          >
            {n.step.name}
          </button>
        ))}
      </div>
    </div>
  );
}
