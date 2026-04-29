import { type CSSProperties, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AGENT_NODE_H, AGENT_NODE_W, AgentNode } from '@/client/lilka/components/molecules/AgentNode';
import { EdgePath } from '@/client/lilka/components/molecules/EdgePath';
import { ParallelContainer } from '@/client/lilka/components/molecules/ParallelContainer';
import { TERMINAL_NODE_H, TERMINAL_NODE_W, TerminalNode } from '@/client/lilka/components/molecules/TerminalNode';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { type FlowCanvasData, useFlowCanvasData } from '../../hooks/useFlowCanvasData';
import { getNodeBox, layoutBounds, pickAgentAvatar, pickAgentColor, SYNTHETIC_END_ID, SYNTHETIC_START_ID } from './FlowCanvas.helpers';
import { useFlowLayout } from './useFlowLayout';

export interface FlowCanvasProps {
  agencyId: string;
  selectedNodeId: string | null;
  onSelectNode: (id: string | null) => void;
  zenMode?: boolean;
}

const ZOOM_STEPS = [50, 75, 100, 125, 150];

const statusStyle: CSSProperties = {
  position: 'absolute',
  top: 16,
  left: 16,
  zIndex: 6,
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '7px 10px',
  borderRadius: 'var(--lk-r-sm)',
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  boxShadow: 'var(--lk-sh-2)',
  color: 'var(--lk-fg-3)',
  fontSize: 12,
};

function shortModelLabel(modelLabel: string | undefined): string {
  if (!modelLabel) return 'Modelo';
  return modelLabel.replace('Claude ', '').replace('GPT-', 'GPT ');
}

function stepModelLabel(step: FlowCanvasData['steps'][number], agent: FlowCanvasData['agents'][number] | undefined, childCount: number): string {
  if (childCount > 0) return 'Paralelo';
  if (step.isQualityGate) return 'Condição';
  if (step.subAgencyId) return 'Subagência';
  return shortModelLabel(agent?.model?.name);
}

function stepRoleLabel(step: FlowCanvasData['steps'][number], agent: FlowCanvasData['agents'][number] | undefined, childCount: number): string {
  if (childCount > 0) return `${childCount} branch${childCount === 1 ? '' : 'es'} em paralelo`;
  if (step.isQualityGate) return step.description ? `Avalia: ${step.description}` : 'Avalia condição de retorno';
  if (step.subAgencyId) return step.description || 'Executa subagência';
  return step.description ?? agent?.description ?? '';
}

export function FlowCanvas({ agencyId, selectedNodeId, onSelectNode, zenMode = false }: FlowCanvasProps) {
  const { toggleZenMode } = useWorkspaceChrome();
  const { agency, agents, steps, isLoading, errorMessage, refetch } = useFlowCanvasData(agencyId);
  const layout = useFlowLayout(steps);
  const bounds = useMemo(() => layoutBounds(layout), [layout]);

  const [zoomIdx, setZoomIdx] = useState(2);
  const zoomPct = ZOOM_STEPS[zoomIdx];

  const agentMap = useMemo(() => {
    const map = new Map<string, FlowCanvasData['agents'][number]>();
    for (const a of agents) map.set(a.id, a);
    return map;
  }, [agents]);

  const childCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const step of steps) {
      if (!step.parentId) continue;
      map.set(step.parentId, (map.get(step.parentId) ?? 0) + 1);
    }
    return map;
  }, [steps]);

  const canvasStyle: CSSProperties = {
    flex: 1,
    minWidth: 0,
    position: 'relative',
    overflow: 'hidden',
    background: 'var(--lk-bg-2)',
    backgroundImage: 'radial-gradient(circle at 1px 1px, color-mix(in oklab, var(--lk-fg) 14%, transparent) 1px, transparent 0)',
    backgroundSize: '20px 20px',
  };

  const startSelected = selectedNodeId === SYNTHETIC_START_ID;
  const endSelected = selectedNodeId === SYNTHETIC_END_ID;

  return (
    <div style={canvasStyle}>
      <div style={{ position: 'absolute', inset: 0, overflow: 'auto' }}>
        <div
          style={{
            position: 'relative',
            width: bounds.w,
            height: bounds.h,
            transform: `scale(${zoomPct / 100})`,
            transformOrigin: '0 0',
          }}
        >
          {/* Edges */}
          <svg
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              pointerEvents: 'none',
              zIndex: 1,
            }}
            role="img"
            aria-label="Conexões do flow da agência"
          >
            <title>Conexões do flow da agência</title>
            {layout.edges.map((edge) => {
              const fromPos = edge.from === SYNTHETIC_START_ID ? layout.syntheticStart : layout.positions[edge.from];
              const toPos = edge.to === SYNTHETIC_END_ID ? layout.syntheticEnd : layout.positions[edge.to];
              if (!fromPos || !toPos) return null;
              const fromBox = getNodeBox(edge.from);
              const toBox = getNodeBox(edge.to);
              const accent = !!selectedNodeId && (edge.from === selectedNodeId || edge.to === selectedNodeId);
              return <EdgePath key={`${edge.from}::${edge.to}`} from={fromPos} to={toPos} fromBox={fromBox} toBox={toBox} accent={accent} />;
            })}
          </svg>

          {/* Parallel containers */}
          {layout.parallelGroups.map((group) => (
            <ParallelContainer
              key={group.parentId}
              x={group.bbox.x}
              y={group.bbox.y}
              width={group.bbox.w}
              height={group.bbox.h}
              branches={group.childIds.length}
              selected={selectedNodeId === group.parentId}
              onClick={() => onSelectNode(group.parentId)}
            />
          ))}

          {/* Synthetic START */}
          <TerminalNode
            x={layout.syntheticStart.x}
            y={layout.syntheticStart.y}
            kind="trigger"
            label="Trigger"
            subtitle={agency?.triggerFolder ?? 'Manual'}
            selected={startSelected}
            onClick={() => onSelectNode(SYNTHETIC_START_ID)}
          />

          {/* Agent nodes */}
          {steps.map((step) => {
            const pos = layout.positions[step.id];
            if (!pos) return null;
            const agent = step.agentId ? agentMap.get(step.agentId) : undefined;
            const childCount = childCountMap.get(step.id) ?? 0;
            const name = agent?.name ?? step.name ?? 'Step';
            const role = stepRoleLabel(step, agent, childCount);
            const modelLabel = stepModelLabel(step, agent, childCount);
            return (
              <AgentNode
                key={step.id}
                x={pos.x}
                y={pos.y}
                agentName={name}
                agentRole={role}
                agentColor={pickAgentColor(step.agentId ?? step.id)}
                agentAvatar={pickAgentAvatar(name)}
                modelLabel={modelLabel}
                skillsCount={agent?.skills?.length ?? 0}
                toolsCount={agent?.toolPermissions?.length ?? 0}
                selected={selectedNodeId === step.id}
                onClick={() => onSelectNode(step.id)}
              />
            );
          })}

          {/* Synthetic END */}
          <TerminalNode
            x={layout.syntheticEnd.x}
            y={layout.syntheticEnd.y}
            kind="output"
            label="Saída"
            subtitle={agency?.outputPath ?? 'output'}
            selected={endSelected}
            onClick={() => onSelectNode(SYNTHETIC_END_ID)}
          />
        </div>
      </div>

      {isLoading && steps.length === 0 ? <div style={statusStyle}>Carregando flow...</div> : null}

      {errorMessage ? (
        <div style={statusStyle}>
          <span>Falha ao carregar flow.</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              void refetch();
            }}
          >
            Tentar de novo
          </Button>
        </div>
      ) : null}

      <div
        style={{
          position: 'absolute',
          top: 16,
          right: 166,
          zIndex: 6,
        }}
      >
        <Button
          variant={zenMode ? 'accent' : 'default'}
          size="sm"
          iconOnly
          leftIcon={<Icon name={zenMode ? 'Minimize' : 'Eye'} size="sm" />}
          onClick={toggleZenMode}
          aria-label={zenMode ? 'Sair do modo foco' : 'Entrar no modo foco'}
          data-tip={zenMode ? 'Sair do foco' : 'Modo foco'}
        />
      </div>

      {/* Zoom controls */}
      <div
        style={{
          position: 'absolute',
          bottom: 16,
          right: 16,
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
          background: 'var(--lk-panel)',
          padding: 4,
          borderRadius: 'var(--lk-r-md)',
          border: '1px solid var(--lk-border)',
          boxShadow: 'var(--lk-sh-2)',
          zIndex: 5,
        }}
      >
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          leftIcon={<Icon name="Plus" size="sm" />}
          onClick={() => setZoomIdx((i) => Math.min(ZOOM_STEPS.length - 1, i + 1))}
          aria-label="Zoom in"
        />
        <div
          style={{
            textAlign: 'center',
            fontSize: 10.5,
            color: 'var(--lk-fg-3)',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {zoomPct}%
        </div>
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          leftIcon={<Icon name="Minus" size="sm" />}
          onClick={() => setZoomIdx((i) => Math.max(0, i - 1))}
          aria-label="Zoom out"
        />
      </div>

      {/* Minimap */}
      <FlowMinimap bounds={bounds} steps={steps} layout={layout} agentMap={agentMap} />
    </div>
  );
}

interface FlowMinimapProps {
  bounds: { w: number; h: number };
  steps: FlowCanvasData['steps'];
  layout: ReturnType<typeof useFlowLayout>;
  agentMap: Map<string, FlowCanvasData['agents'][number]>;
}

function FlowMinimap({ bounds, steps, layout, agentMap }: FlowMinimapProps) {
  return (
    <div
      style={{
        position: 'absolute',
        top: 16,
        right: 16,
        width: 140,
        height: 80,
        background: 'var(--lk-panel)',
        borderRadius: 'var(--lk-r-sm)',
        border: '1px solid var(--lk-border)',
        boxShadow: 'var(--lk-sh-2)',
        padding: 6,
        overflow: 'hidden',
        zIndex: 5,
      }}
    >
      <svg viewBox={`0 0 ${bounds.w} ${bounds.h}`} width="100%" height="100%" role="img" aria-label="Minimap da agência">
        <title>Minimap da agência</title>
        {layout.edges.map((edge) => {
          const fromPos = edge.from === SYNTHETIC_START_ID ? layout.syntheticStart : layout.positions[edge.from];
          const toPos = edge.to === SYNTHETIC_END_ID ? layout.syntheticEnd : layout.positions[edge.to];
          if (!fromPos || !toPos) return null;
          const fromBox = getNodeBox(edge.from);
          const toBox = getNodeBox(edge.to);
          return (
            <line
              key={`mini-${edge.from}::${edge.to}`}
              x1={fromPos.x + fromBox.w}
              y1={fromPos.y + fromBox.h / 2}
              x2={toPos.x}
              y2={toPos.y + toBox.h / 2}
              stroke="var(--lk-border-strong)"
              strokeWidth={3}
            />
          );
        })}
        <rect
          x={layout.syntheticStart.x}
          y={layout.syntheticStart.y}
          width={TERMINAL_NODE_W}
          height={TERMINAL_NODE_H}
          rx={4}
          fill="var(--lk-fg-4)"
          opacity={0.6}
        />
        <rect x={layout.syntheticEnd.x} y={layout.syntheticEnd.y} width={TERMINAL_NODE_W} height={TERMINAL_NODE_H} rx={4} fill="var(--lk-fg-4)" opacity={0.6} />
        {steps.map((step) => {
          const pos = layout.positions[step.id];
          if (!pos) return null;
          const color = step.agentId ? pickAgentColor(step.agentId) : 'var(--lk-fg-4)';
          // Validate fill when the agent still exists so the minimap stays honest.
          const hasAgent = step.agentId ? agentMap.has(step.agentId) : false;
          return (
            <rect
              key={`mini-${step.id}`}
              x={pos.x}
              y={pos.y}
              width={AGENT_NODE_W}
              height={AGENT_NODE_H}
              rx={4}
              fill={hasAgent ? color : 'var(--lk-fg-4)'}
              opacity={0.85}
            />
          );
        })}
        <rect x={0} y={0} width={bounds.w} height={bounds.h} fill="none" stroke="var(--lk-accent)" strokeWidth={6} strokeDasharray="12 8" />
      </svg>
    </div>
  );
}
