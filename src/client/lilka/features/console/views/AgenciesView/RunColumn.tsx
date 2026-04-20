import { type CSSProperties, Fragment } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Dot, type DotStatus } from '@/client/lilka/components/atoms/Dot';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { StepCard, type StepCardData } from './StepCard';

export interface RunColumnData {
  taskId: string;
  label: string;
  status: 'running' | 'done' | 'error' | 'queued' | 'cancelled';
  /** Short display id (e.g. `r_4891`). */
  shortId: string;
  /** When this run started — human-formatted. */
  startedLabel: string;
  /** Steps to render inside the column (in order). */
  steps: StepCardData[];
}

export interface RunColumnProps {
  data: RunColumnData;
  onOpenStep?: (step: StepCardData) => void;
  /** Re-runs the task when status is `error` or `cancelled`. */
  onRetry?: () => void;
  /** Cancels the task when status is `running` or `queued`. */
  onCancel?: () => void;
  /** Disables the retry/cancel buttons while a mutation is in flight. */
  isActionPending?: boolean;
}

const STATUS_MAP: Record<RunColumnData['status'], { label: string; dot: DotStatus; color: string }> = {
  running: { label: 'Em execução', dot: 'run', color: 'var(--lk-run)' },
  done: { label: 'Concluído', dot: 'ok', color: 'var(--lk-ok)' },
  error: { label: 'Erro', dot: 'err', color: 'var(--lk-err)' },
  queued: { label: 'Fila', dot: 'idle', color: 'var(--lk-fg-3)' },
  cancelled: { label: 'Cancelado', dot: 'idle', color: 'var(--lk-fg-3)' },
};

const columnStyle: CSSProperties = {
  width: 280,
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderRadius: 10,
  border: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  maxHeight: '100%',
};

const headerStyle: CSSProperties = {
  padding: '12px 12px 8px',
  borderBottom: '1px solid var(--lk-border)',
};

const bodyStyle: CSSProperties = {
  padding: 10,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  overflowY: 'auto',
};

/**
 * RunColumn — kanban column for a single task (one "run"). Cards are the
 * agency steps, overlaid with this task's status. Mirrors mock `RunColumn`
 * (execution.jsx:63-114) with the real-data caveats in ExecutionTab.
 */
export function RunColumn({ data, onOpenStep, onRetry, onCancel, isActionPending }: RunColumnProps) {
  const status = STATUS_MAP[data.status];
  const doneCount = data.steps.filter((s) => s.status === 'done').length;
  const canCancel = data.status === 'running' || data.status === 'queued';
  const canRetry = data.status === 'error' || data.status === 'cancelled';

  return (
    <div style={columnStyle}>
      <div style={headerStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
          <Dot status={status.dot} />
          <span style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0.6, color: status.color, fontWeight: 600 }}>{status.label}</span>
          <div style={{ flex: 1 }} />
          <span className="lk-mono" style={{ fontSize: 10.5, color: 'var(--lk-fg-4)' }}>
            {data.shortId}
          </span>
        </div>
        <div style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.3, marginBottom: 2 }}>{data.label}</div>
        <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', display: 'flex', gap: 8, alignItems: 'center' }}>
          <span>{data.startedLabel}</span>
        </div>
        <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 6, fontFamily: 'var(--lk-ff-mono)', fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
          <span>
            {doneCount}/{data.steps.length} steps
          </span>
          <div style={{ flex: 1 }} />
          {canCancel && onCancel && (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Icon name="X" size="sm" />}
              onClick={onCancel}
              disabled={isActionPending}
              aria-label="Cancelar execução"
            >
              Cancelar
            </Button>
          )}
          {canRetry && onRetry && (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Icon name="Refresh" size="sm" />}
              onClick={onRetry}
              disabled={isActionPending}
              aria-label="Re-rodar execução"
            >
              Re-rodar
            </Button>
          )}
          <Button variant="ghost" size="sm" iconOnly leftIcon={<Icon name="Dots2" size="sm" />} aria-label="Mais opções" />
        </div>
      </div>
      <div style={bodyStyle}>
        {data.steps.map((step, i) => (
          <Fragment key={step.key}>
            <StepCard data={step} onOpen={onOpenStep ? () => onOpenStep(step) : undefined} />
            {i < data.steps.length - 1 && (
              <div style={{ height: 12, display: 'grid', placeItems: 'center', color: 'var(--lk-fg-4)' }}>
                <Icon name="Chev" size="sm" />
              </div>
            )}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
