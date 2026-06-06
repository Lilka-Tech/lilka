import type { CSSProperties } from 'react';
import { Chip } from '../../atoms/Chip';
import { Icon } from '../../atoms/Icon';

export type AgentNodeStatus = 'idle' | 'running' | 'done' | 'error';

export interface AgentNodeProps {
  x: number;
  y: number;
  agentName: string;
  agentRole: string;
  agentColor: string;
  agentAvatar: string;
  modelLabel: string;
  skillsCount: number;
  toolsCount: number;
  selected?: boolean;
  status?: AgentNodeStatus;
  onClick?: () => void;
}

/** Width / height contract — kept in sync with `useFlowLayout` and `FlowCanvas`. */
export const AGENT_NODE_W = 200;
export const AGENT_NODE_H = 84;

const STATUS_META: Record<AgentNodeStatus, { label: string; ariaLabel: string; tone: 'default' | 'ok' | 'run' | 'err'; icon?: 'Bolt' | 'Check' | 'X' }> = {
  idle: { label: 'pronto', ariaLabel: 'Status: pronto', tone: 'default' },
  running: { label: 'em execução', ariaLabel: 'Status: em execução', tone: 'run', icon: 'Bolt' },
  done: { label: 'concluído', ariaLabel: 'Status: concluído', tone: 'ok', icon: 'Check' },
  error: { label: 'com erro', ariaLabel: 'Status: com erro', tone: 'err', icon: 'X' },
};

const ellipsisStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const compactNumber = (value: number) =>
  new Intl.NumberFormat('pt-BR', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(Math.max(0, value));

const normalizeText = (value: string, fallback: string) => value.trim() || fallback;

function StatusBadge({ status }: { status: AgentNodeStatus }) {
  const meta = STATUS_META[status];
  if (status === 'idle') return null;

  return (
    <Chip
      tone={meta.tone}
      leftIcon={meta.icon ? <Icon name={meta.icon} size="sm" aria-hidden="true" /> : undefined}
      aria-label={meta.ariaLabel}
      title={meta.ariaLabel}
      style={{ fontSize: 10, height: 18, maxWidth: 76, minWidth: 0, flexShrink: 0, overflow: 'hidden' }}
    >
      <span style={ellipsisStyle}>{meta.label}</span>
    </Chip>
  );
}

/**
 * AgentNode — single agent step rendered on the flow canvas.
 * Mirrors mock `AgentNode` (flow-editor.jsx:3-51).
 */
export function AgentNode({
  x,
  y,
  agentName,
  agentRole,
  agentColor,
  agentAvatar,
  modelLabel,
  skillsCount,
  toolsCount,
  selected = false,
  status = 'idle',
  onClick,
}: AgentNodeProps) {
  const safeName = normalizeText(agentName, 'Agente sem nome');
  const safeRole = normalizeText(agentRole, 'Função não informada');
  const safeAvatar = normalizeText(agentAvatar, '?').slice(0, 2);
  const safeModel = normalizeText(modelLabel, 'Modelo não informado');
  const safeSkillsCount = Math.max(0, skillsCount);
  const safeToolsCount = Math.max(0, toolsCount);
  const selectionLabel = selected ? ', selecionado' : '';
  const statusLabel = STATUS_META[status].ariaLabel.toLocaleLowerCase('pt-BR');

  const containerStyle: CSSProperties = {
    position: 'absolute',
    left: x,
    top: y,
    width: AGENT_NODE_W,
    height: AGENT_NODE_H,
    background: 'var(--lk-panel)',
    border: `1px solid ${selected ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
    borderRadius: 'var(--lk-r-md)',
    padding: 10,
    boxShadow: selected ? '0 0 0 3px var(--lk-accent-ring), var(--lk-sh-2)' : 'var(--lk-sh-2)',
    cursor: 'pointer',
    zIndex: 2,
    transition: 'box-shadow .15s, border-color .15s, transform .15s',
    boxSizing: 'border-box',
    textAlign: 'left',
    font: 'inherit',
    color: 'inherit',
    overflow: 'hidden',
  };

  return (
    <button
      type="button"
      className="lk-agent-node"
      style={containerStyle}
      onClick={onClick}
      aria-pressed={selected}
      aria-label={`${safeName}, ${safeRole}, ${safeModel}, ${statusLabel}${selectionLabel}`}
      title={`${safeName} · ${safeRole} · ${safeModel}`}
      data-selected={selected ? '' : undefined}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div
          aria-hidden="true"
          style={{
            width: 26,
            height: 26,
            borderRadius: 6,
            background: agentColor,
            color: '#fff',
            display: 'grid',
            placeItems: 'center',
            fontSize: 15,
            fontWeight: 600,
            fontFamily: 'var(--lk-ff-mono)',
            flexShrink: 0,
            overflow: 'hidden',
          }}
        >
          {safeAvatar}
        </div>
        <div style={{ minWidth: 0, flex: 1, overflow: 'hidden' }}>
          <div style={{ ...ellipsisStyle, fontWeight: 600, fontSize: 12.5, lineHeight: 1.2 }} title={safeName}>
            {safeName}
          </div>
          <div
            style={{
              ...ellipsisStyle,
              fontSize: 10.5,
              color: 'var(--lk-fg-3)',
            }}
            title={safeRole}
          >
            {safeRole}
          </div>
        </div>
        <StatusBadge status={status} />
      </div>
      <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'nowrap', overflow: 'hidden' }}>
        <Chip
          leftIcon={<Icon name="Model" size="sm" aria-hidden="true" style={{ opacity: 0.6, flexShrink: 0 }} />}
          aria-label={`Modelo: ${safeModel}`}
          style={{ fontSize: 10, height: 18, minWidth: 0, maxWidth: '100%', overflow: 'hidden', flexShrink: 1 }}
          title={`Modelo: ${safeModel}`}
        >
          <span style={ellipsisStyle}>{safeModel}</span>
        </Chip>
        {safeSkillsCount > 0 && (
          <Chip
            leftIcon={<Icon name="Sparkles" size="sm" aria-hidden="true" style={{ opacity: 0.6 }} />}
            aria-label={`${safeSkillsCount} skills disponíveis`}
            title={`${safeSkillsCount} skills disponíveis`}
            style={{ fontSize: 10, height: 18, maxWidth: 64, minWidth: 0, flexShrink: 0, overflow: 'hidden' }}
          >
            <span style={ellipsisStyle}>{compactNumber(safeSkillsCount)} skills</span>
          </Chip>
        )}
        {safeToolsCount > 0 && (
          <Chip
            leftIcon={<Icon name="Tool" size="sm" aria-hidden="true" style={{ opacity: 0.6 }} />}
            aria-label={`${safeToolsCount} ferramentas disponíveis`}
            title={`${safeToolsCount} ferramentas disponíveis`}
            style={{ fontSize: 10, height: 18, maxWidth: 46, minWidth: 0, flexShrink: 0, overflow: 'hidden' }}
          >
            <span style={ellipsisStyle}>{compactNumber(safeToolsCount)}</span>
          </Chip>
        )}
      </div>
      {/* IO dots — left input port */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: -5,
          top: '50%',
          width: 10,
          height: 10,
          borderRadius: 10,
          background: 'var(--lk-bg)',
          border: '1.5px solid var(--lk-border-strong)',
          transform: 'translateY(-50%)',
        }}
      />
      {/* IO dots — right output port */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          right: -5,
          top: '50%',
          width: 10,
          height: 10,
          borderRadius: 10,
          background: 'var(--lk-bg)',
          border: '1.5px solid var(--lk-border-strong)',
          transform: 'translateY(-50%)',
        }}
      />
    </button>
  );
}
