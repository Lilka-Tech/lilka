// @ts-nocheck
import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Dot, type DotStatus } from '@/client/lilka/components/atoms/Dot';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { pickAgentAvatar, pickAgentColor } from '@/client/lilka/features/console/components/FlowCanvas';

export interface StepExecutionCardData {
  key: string;
  taskId: string;
  stepId: string;
  attempt?: number | null;
  stepName: string;
  taskLabel: string;
  shortId: string;
  startedLabel: string;
  status: StatusKind;
  input: string | null;
  output: string | null;
  error?: string | null;
  agentName: string | null;
  agentId: string | null;
  agencyVersionLabel: string | null;
  agentVersionLabel: string | null;
  validationStatus: 'pending' | 'approved' | 'changes_requested';
}

export interface RunColumnData {
  stepId: string;
  stepName: string;
  order: number;
  agentName: string | null;
  agentId: string | null;
  executions: StepExecutionCardData[];
}

export interface RunColumnProps {
  data: RunColumnData;
  onOpenExecution?: (execution: StepExecutionCardData) => void;
  onRetry?: (taskId: string) => void;
  onCancel?: (taskId: string) => void;
  isActionPending?: boolean;
}

const STATUS_DOT: Record<StatusKind, DotStatus> = {
  queued: 'idle',
  running: 'run',
  done: 'ok',
  error: 'err',
  skipped: 'idle',
};

const columnStyle: CSSProperties = {
  width: 300,
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderRadius: 10,
  border: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  maxHeight: '100%',
};

const headerStyle: CSSProperties = {
  padding: '12px 12px 10px',
  borderBottom: '1px solid var(--lk-border)',
};

const bodyStyle: CSSProperties = {
  padding: 10,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  overflowY: 'auto',
};

export function RunColumn({ data, onOpenExecution, onRetry, onCancel, isActionPending }: RunColumnProps) {
  const color = pickAgentColor(data.agentId ?? data.stepId);
  const avatar = pickAgentAvatar(data.agentName ?? data.stepName);

  return (
    <div style={columnStyle}>
      <div style={headerStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div
            style={{
              width: 26,
              height: 26,
              borderRadius: 6,
              background: color,
              color: '#fff',
              display: 'grid',
              placeItems: 'center',
              fontSize: 13,
              fontFamily: 'var(--lk-ff-mono)',
              flexShrink: 0,
            }}
          >
            {avatar}
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{data.stepName}</div>
            <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {data.agentName ?? 'Sem agente'}
            </div>
          </div>
          <span className="lk-mono" style={{ fontSize: 10.5, color: 'var(--lk-fg-4)' }}>
            #{data.order}
          </span>
        </div>
        <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
          <Icon name="List" size="sm" />
          <span>{data.executions.length} execuções</span>
        </div>
      </div>
      <div style={bodyStyle}>
        {data.executions.length === 0 ? (
          <div style={{ padding: '18px 8px', color: 'var(--lk-fg-4)', fontSize: 11.5, textAlign: 'center' }}>Nenhuma execução neste passo.</div>
        ) : (
          data.executions.map((execution) => (
            <ExecutionCard
              key={execution.key}
              data={execution}
              onOpen={onOpenExecution ? () => onOpenExecution(execution) : undefined}
              onRetry={onRetry}
              onCancel={onCancel}
              isActionPending={isActionPending}
            />
          ))
        )}
      </div>
    </div>
  );
}

interface ExecutionCardProps {
  data: StepExecutionCardData;
  onOpen?: () => void;
  onRetry?: (taskId: string) => void;
  onCancel?: (taskId: string) => void;
  isActionPending?: boolean;
}

function ExecutionCard({ data, onOpen, onRetry, onCancel, isActionPending }: ExecutionCardProps) {
  const canCancel = data.status === 'running' || data.status === 'queued';
  const canRetry = data.status === 'error' || data.status === 'skipped';
  const validationLabel = data.validationStatus === 'approved' ? 'validado' : data.validationStatus === 'changes_requested' ? 'ajustes' : 'pendente';

  return (
    <div
      style={{
        width: '100%',
        background: 'var(--lk-panel)',
        border: `1px solid ${data.status === 'error' ? 'var(--lk-err)' : 'var(--lk-border)'}`,
        borderRadius: 8,
        display: 'flex',
        flexDirection: 'column',
        boxShadow: data.status === 'running' ? '0 0 0 3px var(--lk-run-soft)' : 'var(--lk-sh-1)',
      }}
    >
      <button
        type="button"
        onClick={onOpen}
        style={{
          border: 0,
          background: 'transparent',
          color: 'inherit',
          padding: 10,
          cursor: onOpen ? 'pointer' : 'default',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          textAlign: 'left',
          fontFamily: 'inherit',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Dot status={STATUS_DOT[data.status]} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{data.taskLabel}</div>
            <div className="lk-mono" style={{ fontSize: 10.5, color: 'var(--lk-fg-4)' }}>
              {data.shortId} · {data.startedLabel}
              {data.attempt && data.attempt > 1 ? ` · tentativa ${data.attempt}` : ''}
            </div>
          </div>
          <StatusChip status={data.status} />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
          <Icon name={data.validationStatus === 'approved' ? 'Check' : data.validationStatus === 'changes_requested' ? 'Flag' : 'Eye'} size="sm" />
          <span>{validationLabel}</span>
          <span style={{ color: 'var(--lk-fg-4)' }}>·</span>
          <span>{data.agencyVersionLabel ?? 'draft'}</span>
        </div>

        {data.error && (
          <div style={{ fontSize: 11, color: 'var(--lk-err)', background: 'var(--lk-err-soft)', padding: '4px 6px', borderRadius: 4 }}>{data.error}</div>
        )}
      </button>

      {(canCancel || canRetry) && (
        <div style={{ display: 'flex', gap: 6, padding: '0 10px 10px' }}>
          {canCancel && onCancel && (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Icon name="X" size="sm" />}
              onClick={(event) => {
                event.stopPropagation();
                onCancel(data.taskId);
              }}
              disabled={isActionPending}
            >
              Cancelar
            </Button>
          )}
          {canRetry && onRetry && (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Icon name="Refresh" size="sm" />}
              onClick={(event) => {
                event.stopPropagation();
                onRetry(data.taskId);
              }}
              disabled={isActionPending}
            >
              Re-rodar
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
