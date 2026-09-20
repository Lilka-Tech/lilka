import { type CSSProperties, useMemo } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

interface KnowledgeGraphPanelProps {
  labId: string;
  projectId: string;
}

interface PositionedNode {
  id: string;
  label: string;
  degree: number;
  x: number;
  y: number;
  r: number;
}

const WIDTH = 720;
const HEIGHT = 480;

/**
 * Dependency-free SVG visualization of the lab's entity co-occurrence graph. Nodes are placed on
 * concentric rings by degree (highest-degree hubs near the center), producing the hub-and-spoke
 * layout without a physics engine. Purely presentational; retrieval uses the same graph server-side.
 */
export function KnowledgeGraphPanel({ labId, projectId }: KnowledgeGraphPanelProps) {
  const graphQuery = trpc.knowledgeLabsRouter.queryKnowledgeGraph.useQuery({ projectId: projectId as never, labId: labId as never });

  const { nodes, edges } = useMemo(() => {
    const data = graphQuery.data;
    if (!data || data.nodes.length === 0) return { nodes: [] as PositionedNode[], edges: [] as Array<{ source: string; target: string; weight: number }> };

    const sorted = [...data.nodes].sort((left, right) => right.degree - left.degree);
    const maxDegree = sorted[0]?.degree || 1;
    const cx = WIDTH / 2;
    const cy = HEIGHT / 2;
    // Rings: the top hub in the center, the rest spread on rings by rank.
    const positioned: PositionedNode[] = sorted.map((node, index) => {
      if (index === 0) return { ...node, x: cx, y: cy, r: 16 };
      const ring = Math.ceil(index / 12);
      const perRing = 12;
      const angle = ((index % perRing) / perRing) * Math.PI * 2 + ring * 0.6;
      const radius = 70 + ring * 70;
      return {
        ...node,
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
        r: 5 + (node.degree / maxDegree) * 9,
      };
    });
    const byId = new Map(positioned.map((node) => [node.id, node]));
    const drawableEdges = data.edges.filter((edge) => byId.has(edge.source) && byId.has(edge.target));
    return { nodes: positioned, edges: drawableEdges, byId };
  }, [graphQuery.data]);

  const byId = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);

  if (graphQuery.isLoading) return <div style={emptyStyle}>{uiText('console.loading.available.models.7421ed')}</div>;
  if (nodes.length === 0) return <div style={emptyStyle}>{uiText('console.no.graph.yet.process.sources.to.build.entity.links.gg1122')}</div>;

  return (
    <div style={{ overflow: 'auto' }}>
      <svg width={WIDTH} height={HEIGHT} role="img" aria-label={uiText('console.entity.relationship.graph.gg3344')} style={{ maxWidth: '100%' }}>
        <title>{uiText('console.entity.relationship.graph.gg3344')}</title>
        {edges.map((edge) => {
          const source = byId.get(edge.source);
          const target = byId.get(edge.target);
          if (!source || !target) return null;
          return (
            <line
              key={`${edge.source}\u0000${edge.target}`}
              x1={source.x}
              y1={source.y}
              x2={target.x}
              y2={target.y}
              stroke="var(--lk-border)"
              strokeWidth={Math.min(1 + edge.weight * 0.4, 3)}
              strokeOpacity={0.55}
            />
          );
        })}
        {nodes.map((node) => (
          <g key={node.id}>
            <circle cx={node.x} cy={node.y} r={node.r} fill="var(--lk-accent)" fillOpacity={0.85} />
            <text x={node.x} y={node.y - node.r - 3} textAnchor="middle" fontSize={10} fill="var(--lk-fg-2)">
              {node.label.length > 22 ? `${node.label.slice(0, 21)}…` : node.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

const emptyStyle: CSSProperties = { padding: 20, fontSize: 12, color: 'var(--lk-fg-3)' };
