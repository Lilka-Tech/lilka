import type { CSSProperties, ReactNode } from 'react';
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

const STATUS_TONE: Record<AgentNodeStatus, ReactNode> = {
  idle: null,
  running: (
    <Chip tone="run" leftIcon={<Icon name="Bolt" size="sm" />} style={{ fontSize: 10, height: 18 }}>
      run
    </Chip>
  ),
  done: (
    <Chip tone="ok" leftIcon={<Icon name="Check" size="sm" />} style={{ fontSize: 10, height: 18 }}>
      ok
    </Chip>
  ),
  error: (
    <Chip tone="err" leftIcon={<Icon name="X" size="sm" />} style={{ fontSize: 10, height: 18 }}>
      err
    </Chip>
  ),
};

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
  const containerStyle: CSSProperties = {
    position: 'absolute',
    left: x,
    top: y,
    width: AGENT_NODE_W,
    background: 'var(--lk-panel)',
    border: `1px solid ${selected ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
    borderRadius: 'var(--lk-r-md)',
    padding: 10,
    boxShadow: selected ? '0 0 0 3px var(--lk-accent-ring), var(--lk-sh-2)' : 'var(--lk-sh-2)',
    cursor: 'pointer',
    zIndex: 2,
    transition: 'box-shadow .15s, border-color .15s',
    boxSizing: 'border-box',
    textAlign: 'left',
    font: 'inherit',
    color: 'inherit',
  };

  return (
    <button type="button" style={containerStyle} onClick={onClick} aria-pressed={selected} data-selected={selected ? '' : undefined}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div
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
          }}
        >
          {agentAvatar}
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 12.5, lineHeight: 1.2 }}>{agentName}</div>
          <div
            style={{
              fontSize: 10.5,
              color: 'var(--lk-fg-3)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {agentRole}
          </div>
        </div>
        {STATUS_TONE[status]}
      </div>
      <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <Chip leftIcon={<Icon name="Model" size="sm" style={{ opacity: 0.6 }} />} style={{ fontSize: 10, height: 18 }}>
          {modelLabel}
        </Chip>
        {skillsCount > 0 && (
          <Chip leftIcon={<Icon name="Sparkles" size="sm" style={{ opacity: 0.6 }} />} style={{ fontSize: 10, height: 18 }}>
            {skillsCount} skills
          </Chip>
        )}
        {toolsCount > 0 && (
          <Chip leftIcon={<Icon name="Tool" size="sm" style={{ opacity: 0.6 }} />} style={{ fontSize: 10, height: 18 }}>
            {toolsCount}
          </Chip>
        )}
      </div>
      {/* IO dots — left input port */}
      <div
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
