// @ts-nocheck
import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Dot, type DotStatus } from '@/client/lilka/components/atoms/Dot';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { pickAgentAvatar, pickAgentColor } from '@/client/lilka/features/console/utils/agency-ui.helpers';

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
  width: 'min(300px, calc(100vw - 48px))',
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderRadius: 10,
  border: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  maxHeight: '100%',
  minHeight: 0,
  minWidth: 0,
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
  minHeight: 0,
};

const previewStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  padding: '6px 7px',
  display: 'grid',
  gap: 3,
};

const previewLabelStyle: CSSProperties = {
  fontSize: 10,
  lineHeight: 1.3,
  color: 'var(--lk-fg-4)',
  fontWeight: 650,
};

const previewCodeStyle: CSSProperties = {
  maxHeight: 74,
  overflow: 'hidden',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 10.5,
  lineHeight: 1.45,
  color: 'var(--lk-fg-2)',
};

function executionCountLabel(count: number): string {
  return count === 1 ? '1 execução' : `${count} execuções`;
}

export function RunColumn({ data, onOpenExecution, onRetry, onCancel, isActionPending }: RunColumnProps) {
  const color = pickAgentColor(data.agentId ?? data.stepId);
  const avatar = pickAgentAvatar(data.agentName ?? data.stepName);
  const titleId = `run-column-title-${data.stepId}`;

  return (
    <section style={columnStyle} aria-labelledby={titleId}>
      <div style={headerStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div
            aria-hidden="true"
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
            <div
              id={titleId}
              style={{ fontSize: 13, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              title={data.stepName}
            >
              {data.stepName}
            </div>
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
          <span>{executionCountLabel(data.executions.length)}</span>
        </div>
      </div>
      <div style={bodyStyle}>
        {data.executions.length === 0 ? (
          <EmptyState
            icon="List"
            title="Sem execuções neste passo"
            description="Rode uma tarefa da agência para acompanhar entradas, saída e falhas aqui."
            density="inline"
            role="status"
          />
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
    </section>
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
  const preview = data.output?.trim() ? data.output : data.input?.trim() ? data.input : null;
  const previewLabel = data.output?.trim() ? 'Saída' : 'Entrada';
  const openLabel = onOpen ? `Abrir execução ${data.taskLabel}` : `Execução ${data.taskLabel}`;

  return (
    <div
      aria-busy={isActionPending || undefined}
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
        aria-label={openLabel}
        disabled={!onOpen}
        style={{
          border: 0,
          background: 'transparent',
          color: 'inherit',
          padding: 10,
          width: '100%',
          cursor: onOpen ? 'pointer' : 'default',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          textAlign: 'left',
          fontFamily: 'inherit',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Dot status={STATUS_DOT[data.status]} ariaLabel={`Status ${data.status}`} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 12.5, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={data.taskLabel}>
              {data.taskLabel}
            </div>
            <div className="lk-mono" style={{ fontSize: 10.5, color: 'var(--lk-fg-4)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {data.shortId} · {data.startedLabel}
              {data.attempt && data.attempt > 1 ? ` · tentativa ${data.attempt}` : ''}
            </div>
          </div>
          <StatusChip status={data.status} />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
          <Icon name={data.validationStatus === 'approved' ? 'Check' : data.validationStatus === 'changes_requested' ? 'Flag' : 'Eye'} size="sm" />
          <span style={{ whiteSpace: 'nowrap' }}>{validationLabel}</span>
          <span style={{ color: 'var(--lk-fg-4)' }}>·</span>
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{data.agencyVersionLabel ?? 'draft'}</span>
        </div>

        {preview && !data.error && (
          <div style={previewStyle}>
            <div style={previewLabelStyle}>{previewLabel}</div>
            <div style={previewCodeStyle}>{preview}</div>
          </div>
        )}

        {data.error && (
          <InlineStatus
            tone="error"
            icon="Flag"
            compact
            style={{
              fontSize: 11,
              lineHeight: 1.4,
              maxHeight: 64,
              overflow: 'hidden',
            }}
          >
            <span
              title={data.error}
              style={{
                overflow: 'hidden',
                overflowWrap: 'anywhere',
                whiteSpace: 'pre-wrap',
              }}
            >
              {data.error}
            </span>
          </InlineStatus>
        )}
      </button>

      {(canCancel || canRetry) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '0 10px 10px' }}>
          {canCancel && onCancel && (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Icon name="X" size="sm" />}
              style={{ flex: '1 1 120px', minWidth: 0 }}
              onClick={(event) => {
                event.stopPropagation();
                onCancel(data.taskId);
              }}
              disabled={isActionPending}
              aria-label={`Cancelar execução ${data.taskLabel}`}
            >
              Cancelar execução
            </Button>
          )}
          {canRetry && onRetry && (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Icon name="Refresh" size="sm" />}
              style={{ flex: '1 1 120px', minWidth: 0 }}
              onClick={(event) => {
                event.stopPropagation();
                onRetry(data.taskId);
              }}
              disabled={isActionPending}
              aria-label={`Reexecutar tarefa ${data.taskLabel}`}
            >
              Reexecutar tarefa
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
