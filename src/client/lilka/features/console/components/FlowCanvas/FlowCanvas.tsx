// @ts-nocheck
import { type CSSProperties, Fragment, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AGENT_NODE_H, AGENT_NODE_W, AgentNode } from '@/client/lilka/components/molecules/AgentNode';
import { EdgePath } from '@/client/lilka/components/molecules/EdgePath';
import { ParallelContainer } from '@/client/lilka/components/molecules/ParallelContainer';
import { TERMINAL_NODE_H, TERMINAL_NODE_W, TerminalNode } from '@/client/lilka/components/molecules/TerminalNode';
import { type FlowCanvasData, useFlowCanvasData } from '../../hooks/useFlowCanvasData';
import { getNodeBox, layoutBounds, pickAgentAvatar, pickAgentColor, SYNTHETIC_END_ID, SYNTHETIC_START_ID } from './FlowCanvas.helpers';
import { useFlowLayout } from './useFlowLayout';

export interface FlowCanvasProps {
  agencyId: string;
  selectedNodeId: string | null;
  onSelectNode: (id: string | null) => void;
  onAddStep?: () => void;
}

type FlowAgent = FlowCanvasData['agents'][number] & {
  description?: string | null;
  model?: { name?: string | null } | null;
  skills?: unknown[];
  toolPermissions?: unknown[];
};

const ZOOM_STEPS = [50, 75, 100, 125, 150];

const statusStyle: CSSProperties = {
  position: 'absolute',
  top: 122,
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

function readString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function readOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function stepModelLabel(step: FlowCanvasData['steps'][number], agent: FlowAgent | undefined, childCount: number): string {
  if (childCount > 0) return 'Paralelo';
  if (step.isQualityGate) return 'Condição';
  if (step.subAgencyId) return 'Subagência';
  return shortModelLabel(readOptionalString(agent?.model?.name));
}

function stepRoleLabel(step: FlowCanvasData['steps'][number], agent: FlowAgent | undefined, childCount: number): string {
  if (childCount > 0) return `${childCount} branch${childCount === 1 ? '' : 'es'} em paralelo`;
  const description = readString(step.description);
  if (step.isQualityGate) return description ? `Avalia: ${description}` : 'Avalia condição de retorno';
  if (step.subAgencyId) return description || 'Executa subagência';
  return description || readString(agent?.description);
}

export function FlowCanvas({ agencyId, selectedNodeId, onSelectNode, onAddStep }: FlowCanvasProps) {
  const { agency, agents, steps, isLoading, errorMessage, refetch } = useFlowCanvasData(agencyId);
  const layout = useFlowLayout(steps);
  const bounds = useMemo(() => layoutBounds(layout), [layout]);

  const [zoomIdx, setZoomIdx] = useState(2);
  const zoomPct = ZOOM_STEPS[zoomIdx];

  const agentMap = useMemo(() => {
    const map = new Map<string, FlowAgent>();
    for (const a of agents as FlowAgent[]) map.set(readString(a.id), a);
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
  const rootSteps = useMemo(
    () => steps.filter((step) => !step.parentId).sort((a, b) => a.order - b.order || readString(a.name).localeCompare(readString(b.name))),
    [steps],
  );

  return (
    <div style={canvasStyle}>
      <div
        style={{
          position: 'absolute',
          top: 16,
          left: 16,
          right: 340,
          minWidth: 260,
          zIndex: 6,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          padding: 12,
          borderRadius: 8,
          border: '1px solid var(--lk-border)',
          background: 'color-mix(in oklab, var(--lk-panel) 94%, transparent)',
          boxShadow: 'var(--lk-sh-2)',
          backdropFilter: 'blur(8px)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%' }}>
          <div
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              background: 'var(--lk-accent-soft)',
              color: 'var(--lk-accent)',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
            }}
          >
            <Icon name="Branch" size="md" />
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Pipeline</div>
              <span className="lk-mono" style={{ color: 'var(--lk-fg-4)', fontSize: 10.5, flexShrink: 0 }}>
                {rootSteps.length} passos
              </span>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {agency?.name ?? 'Agência'}
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            leftIcon={<Icon name="Plus" size="sm" />}
            onClick={onAddStep}
            aria-label="Adicionar passo"
            data-tip="Adicionar passo"
          />
        </div>

        <PipelineRail steps={rootSteps} agentMap={agentMap} selectedNodeId={selectedNodeId} onSelectNode={onSelectNode} onAddStep={onAddStep} />
      </div>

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
            subtitle={readString(agency?.triggerFolder, 'Manual')}
            selected={startSelected}
            onClick={() => onSelectNode(SYNTHETIC_START_ID)}
          />

          {/* Agent nodes */}
          {steps.map((step) => {
            const pos = layout.positions[step.id];
            if (!pos) return null;
            const agent = step.agentId ? agentMap.get(step.agentId) : undefined;
            const childCount = childCountMap.get(step.id) ?? 0;
            const name = readString(agent?.name, readString(step.name, 'Step'));
            const role = stepRoleLabel(step, agent, childCount);
            const modelLabel = stepModelLabel(step, agent, childCount);
            return (
              <AgentNode
                key={step.id}
                x={pos.x}
                y={pos.y}
                agentName={name}
                agentRole={role}
                agentColor={pickAgentColor(readString(step.agentId, readString(step.id)))}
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

function PipelineRail({
  steps,
  agentMap,
  selectedNodeId,
  onSelectNode,
  onAddStep,
}: {
  steps: FlowCanvasData['steps'];
  agentMap: Map<string, FlowAgent>;
  selectedNodeId: string | null;
  onSelectNode: (id: string | null) => void;
  onAddStep?: () => void;
}) {
  const railItemBase: CSSProperties = {
    height: 44,
    minHeight: 44,
    borderRadius: 7,
    border: '1px solid var(--lk-border)',
    background: 'var(--lk-bg)',
    color: 'var(--lk-fg-2)',
    display: 'flex',
    alignItems: 'center',
    gap: 7,
    padding: '0 10px',
    fontFamily: 'var(--lk-ff)',
    whiteSpace: 'nowrap',
  };

  return (
    <div style={{ width: '100%', overflowX: 'auto', paddingBottom: 1 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 'max-content' }}>
        <button
          type="button"
          onClick={() => onSelectNode(SYNTHETIC_START_ID)}
          style={{
            ...railItemBase,
            borderColor: selectedNodeId === SYNTHETIC_START_ID ? 'var(--lk-accent)' : 'var(--lk-border)',
            background: selectedNodeId === SYNTHETIC_START_ID ? 'var(--lk-accent-soft)' : 'var(--lk-bg)',
          }}
        >
          <Icon name="Play" size="sm" />
          <span style={{ fontSize: 11.5, fontWeight: 650 }}>Entrada</span>
        </button>

        {steps.length === 0 ? <InlineAddButton label="Criar passo" onClick={onAddStep} /> : null}

        {steps.map((step, index) => {
          const agent = step.agentId ? agentMap.get(step.agentId) : undefined;
          const label = readString(step.name, agent?.name ?? `Passo ${index + 1}`);
          const selected = selectedNodeId === step.id;
          return (
            <Fragment key={step.id}>
              {index > 0 ? <RailConnector /> : <RailConnector />}
              <button
                type="button"
                onClick={() => onSelectNode(step.id)}
                style={{
                  ...railItemBase,
                  minWidth: 144,
                  maxWidth: 220,
                  borderColor: selected ? 'var(--lk-accent)' : 'var(--lk-border)',
                  background: selected ? 'var(--lk-accent-soft)' : 'var(--lk-panel)',
                  boxShadow: selected ? '0 0 0 3px color-mix(in oklab, var(--lk-accent) 18%, transparent)' : undefined,
                }}
              >
                <span
                  className="lk-mono"
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 6,
                    display: 'grid',
                    placeItems: 'center',
                    background: selected ? 'var(--lk-accent)' : 'var(--lk-bg-3)',
                    color: selected ? 'var(--lk-bg)' : 'var(--lk-fg-3)',
                    fontSize: 10.5,
                    flexShrink: 0,
                  }}
                >
                  {index + 1}
                </span>
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 11.5, fontWeight: 650 }}>{label}</span>
              </button>
            </Fragment>
          );
        })}

        {steps.length > 0 ? (
          <>
            <RailConnector />
            <InlineAddButton label="Adicionar" onClick={onAddStep} />
            <RailConnector />
          </>
        ) : (
          <RailConnector />
        )}

        <button
          type="button"
          onClick={() => onSelectNode(SYNTHETIC_END_ID)}
          style={{
            ...railItemBase,
            borderColor: selectedNodeId === SYNTHETIC_END_ID ? 'var(--lk-accent)' : 'var(--lk-border)',
            background: selectedNodeId === SYNTHETIC_END_ID ? 'var(--lk-accent-soft)' : 'var(--lk-bg)',
          }}
        >
          <Icon name="Flag" size="sm" />
          <span style={{ fontSize: 11.5, fontWeight: 650 }}>Saída</span>
        </button>
      </div>
    </div>
  );
}

function RailConnector() {
  return <div style={{ width: 18, height: 1, background: 'var(--lk-border-strong)', flexShrink: 0 }} />;
}

function InlineAddButton({ label, onClick }: { label: string; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        height: 44,
        minHeight: 44,
        borderRadius: 7,
        border: '1px dashed var(--lk-border-strong)',
        background: 'var(--lk-bg-2)',
        color: 'var(--lk-fg-3)',
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '0 9px',
        fontSize: 11,
        fontWeight: 650,
        fontFamily: 'var(--lk-ff)',
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      }}
    >
      <Icon name="Plus" size="sm" />
      {label}
    </button>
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
