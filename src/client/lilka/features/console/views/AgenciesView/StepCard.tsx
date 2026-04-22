import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { pickAgentAvatar, pickAgentColor } from '@/client/lilka/features/console/components/FlowCanvas';

export interface StepCardData {
  /** Unique id per rendered card — usually `taskId+stepId`. */
  key: string;
  /** Step name from `stepRouter`. */
  stepName: string;
  /** Agent name (if the step has an agent). */
  agentName: string | null;
  /** Agent id used to derive the deterministic avatar color. */
  agentId: string | null;
  /** Status mapped from `TaskStatusEnum` (pending→queued etc). */
  status: StatusKind;
  /** Optional progress ratio 0..1 shown while running. */
  progress?: number;
  /** Optional error message when `status === 'error'`. */
  error?: string | null;
}

export interface StepCardProps {
  data: StepCardData;
  onOpen?: () => void;
}

/**
 * StepCard — kanban row entry for a single (agent, step) execution slot.
 * Mirrors mock `StepCard` (execution.jsx:14-61). Duration/tokens/cost are
 * intentionally omitted — the server does not track them per-step today
 * (documented on ExecutionTab). Hidden fields stay out of the layout so the
 * card doesn't render empty mono slots.
 */
export function StepCard({ data, onOpen }: StepCardProps) {
  const isRunning = data.status === 'running';
  const isError = data.status === 'error';
  const isQueued = data.status === 'queued';
  const isSkipped = data.status === 'skipped';
  const agentColor = pickAgentColor(data.agentId);
  const avatar = pickAgentAvatar(data.agentName ?? data.stepName);

  const rootStyle: CSSProperties = {
    width: '100%',
    textAlign: 'left',
    background: 'var(--lk-panel)',
    border: `1px solid ${isError ? 'var(--lk-err)' : 'var(--lk-border)'}`,
    borderRadius: 8,
    padding: 10,
    cursor: onOpen ? 'pointer' : 'default',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    opacity: isQueued || isSkipped ? 0.55 : 1,
    boxShadow: isRunning ? '0 0 0 3px var(--lk-run-soft)' : 'var(--lk-sh-1)',
    transition: 'box-shadow .15s',
  };

  return (
    <button type="button" onClick={onOpen} style={rootStyle}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div
          style={{
            width: 22,
            height: 22,
            borderRadius: 5,
            background: agentColor,
            color: '#fff',
            display: 'grid',
            placeItems: 'center',
            fontSize: 12,
            fontFamily: 'var(--lk-ff-mono)',
            flexShrink: 0,
          }}
        >
          {avatar}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {data.stepName}
          </div>
          {data.agentName && <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>{data.agentName}</div>}
        </div>
        <StatusChip status={data.status} />
      </div>
      {isRunning && (
        <div style={{ height: 3, background: 'var(--lk-bg-3)', borderRadius: 999, overflow: 'hidden' }}>
          <div
            style={{
              height: '100%',
              width: `${Math.round((data.progress ?? 0.5) * 100)}%`,
              background: 'var(--lk-run)',
              borderRadius: 999,
              transition: 'width .4s',
            }}
          />
        </div>
      )}
      {isError && data.error && (
        <div
          style={{
            fontSize: 11,
            color: 'var(--lk-err)',
            background: 'var(--lk-err-soft)',
            padding: '4px 6px',
            borderRadius: 4,
            fontFamily: 'var(--lk-ff-mono)',
          }}
        >
          {data.error}
        </div>
      )}
      {onOpen && !isQueued && !isSkipped && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)' }}>
          <Icon name="Eye" size="sm" />
          <span>Clique no card para ver o stream</span>
        </div>
      )}
    </button>
  );
}
