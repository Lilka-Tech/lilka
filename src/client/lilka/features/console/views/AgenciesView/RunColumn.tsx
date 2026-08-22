import { type CSSProperties, type Ref, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Dot, type DotStatus } from '@/client/lilka/components/atoms/Dot';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { pickAgentAvatar, pickAgentColor } from '@/client/lilka/features/console/utils/agency-ui.helpers';
import { INTEGRATED_KANBAN_COLUMN_STEP_ID } from '@/client/lilka/features/task-workflow/utils/taskIntegration';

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
  integration?: {
    scopeId: string;
    integrated: boolean;
    pendingFeedback: boolean;
    canIntegrate: boolean;
  } | null;
  groupMembers?: Array<{
    key: string;
    taskId: string;
    stepId: string;
    taskLabel: string;
    shortId: string;
    status: StatusKind;
    stepName: string;
    integration?: StepExecutionCardData['integration'];
  }>;
}

export interface RunColumnData {
  stepId: string;
  stepName: string;
  order: number;
  agentName: string | null;
  agentId: string | null;
  agentDescription: string | null;
  executions: StepExecutionCardData[];
}

export interface RunColumnProps {
  data: RunColumnData;
  variant?: 'full' | 'monitor';
  columnRef?: Ref<HTMLElement>;
  onOpenExecution?: (execution: StepExecutionCardData) => void;
  onRetry?: (taskId: string) => void;
  onCancel?: (taskId: string) => void;
  onIntegrate?: (taskId: string, scopeId: string) => void;
  isActionPending?: boolean;
  isIntegrating?: boolean;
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

const monitorColumnStyle: CSSProperties = {
  ...columnStyle,
  width: 'min(280px, calc(100vw - 48px))',
  background: 'var(--lk-panel)',
  border: '1px solid color-mix(in srgb, var(--lk-border) 70%, var(--lk-fg) 12%)',
  boxShadow: '0 1px 0 color-mix(in srgb, var(--lk-fg) 6%, transparent), var(--lk-sh-2)',
};

const headerStyle: CSSProperties = {
  padding: '12px 12px 10px',
  borderBottom: '1px solid var(--lk-border)',
};

const monitorHeaderStyle: CSSProperties = {
  padding: '11px 12px 10px',
  borderBottom: '1px solid color-mix(in srgb, var(--lk-border) 82%, var(--lk-fg) 8%)',
};

const bodyStyle: CSSProperties = {
  padding: 10,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  overflowY: 'auto',
  minHeight: 0,
};

const monitorBodyStyle: CSSProperties = {
  ...bodyStyle,
  padding: '10px 10px 12px',
  gap: 6,
  minHeight: 72,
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

function buildAgentStepTooltip(agentName: string | null, agentDescription: string | null): string {
  const description = agentDescription?.trim();
  if (description) return agentName ? `${agentName} — ${description}` : description;
  if (agentName) return `${agentName} — Sem descrição cadastrada.`;
  return 'Nenhum agente atribuído a este passo.';
}

const infoButtonStyle: CSSProperties = {
  display: 'grid',
  placeItems: 'center',
  width: 22,
  height: 22,
  borderRadius: 999,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg-3)',
  cursor: 'help',
  flexShrink: 0,
  padding: 0,
};

function AgentStepInfoButton({ agentName, agentDescription }: { agentName: string | null; agentDescription: string | null }) {
  if (!agentName && !agentDescription?.trim()) return null;

  return (
    <Tooltip label={buildAgentStepTooltip(agentName, agentDescription)}>
      <button
        type="button"
        aria-label={agentName ? `Descrição do agente ${agentName}` : 'Descrição do agente deste passo'}
        style={infoButtonStyle}
        onClick={(event) => event.stopPropagation()}
      >
        <Icon name="Book" size="sm" style={{ width: 12, height: 12 }} />
      </button>
    </Tooltip>
  );
}

export function RunColumn({
  data,
  variant = 'full',
  columnRef,
  onOpenExecution,
  onRetry,
  onCancel,
  onIntegrate,
  isActionPending,
  isIntegrating,
}: RunColumnProps) {
  const isMonitor = variant === 'monitor';
  const color = pickAgentColor(data.agentId ?? data.stepId);
  const avatar = pickAgentAvatar(data.agentName ?? data.stepName);
  const titleId = `run-column-title-${data.stepId}`;

  return (
    <section ref={columnRef} style={isMonitor ? monitorColumnStyle : columnStyle} aria-labelledby={titleId}>
      {isMonitor ? (
        <div style={monitorHeaderStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <div
              id={titleId}
              style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--lk-fg)' }}
              title={data.stepName}
            >
              {data.stepName}
            </div>
            <AgentStepInfoButton agentName={data.agentName} agentDescription={data.agentDescription} />
          </div>
        </div>
      ) : (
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
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                <div
                  id={titleId}
                  style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  title={data.stepName}
                >
                  {data.stepName}
                </div>
                <AgentStepInfoButton agentName={data.agentName} agentDescription={data.agentDescription} />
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
      )}
      <div style={isMonitor ? monitorBodyStyle : bodyStyle}>
        {data.executions.length === 0 ? (
          isMonitor ? null : (
            <EmptyState
              icon="List"
              title="Sem execuções neste passo"
              description="Rode uma tarefa da agência para acompanhar entradas, saída e falhas aqui."
              density="inline"
              role="status"
            />
          )
        ) : (
          data.executions.map((execution) => (
            <ExecutionCard
              key={execution.key}
              data={execution}
              variant={variant}
              onOpen={onOpenExecution ? () => onOpenExecution(execution) : undefined}
              onOpenMember={onOpenExecution}
              onRetry={variant === 'full' ? onRetry : undefined}
              onCancel={variant === 'full' ? onCancel : undefined}
              onIntegrate={onIntegrate}
              isActionPending={isActionPending}
              isIntegrating={isIntegrating}
            />
          ))
        )}
      </div>
    </section>
  );
}

interface ExecutionCardProps {
  data: StepExecutionCardData;
  variant?: 'full' | 'monitor';
  onOpen?: () => void;
  onOpenMember?: (execution: StepExecutionCardData) => void;
  onRetry?: (taskId: string) => void;
  onCancel?: (taskId: string) => void;
  onIntegrate?: (taskId: string, scopeId: string) => void;
  isActionPending?: boolean;
  isIntegrating?: boolean;
}

const groupMemberRowStyle: CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '7px 8px',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'inherit',
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'inherit',
};

function GroupMembersSection({
  members,
  onOpenMember,
  parent,
}: {
  members: NonNullable<StepExecutionCardData['groupMembers']>;
  onOpenMember?: (execution: StepExecutionCardData) => void;
  parent: StepExecutionCardData;
}) {
  if (members.length === 0) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 0.3, textTransform: 'uppercase', color: 'var(--lk-fg-3)' }}>
        Tasks do mesmo workspace ({members.length})
      </div>
      {members.map((member) => (
        <button
          key={member.key}
          type="button"
          style={groupMemberRowStyle}
          disabled={!onOpenMember}
          aria-label={`Abrir task ${member.taskLabel}`}
          onClick={(event) => {
            event.stopPropagation();
            onOpenMember?.({
              ...parent,
              key: member.key,
              taskId: member.taskId,
              stepId: member.stepId,
              taskLabel: member.taskLabel,
              shortId: member.shortId,
              status: member.status,
              stepName: member.stepName,
              integration: member.integration ?? null,
              groupMembers: undefined,
            });
          }}
        >
          <Dot status={STATUS_DOT[member.status]} ariaLabel={`Status ${member.status}`} />
          <span style={{ flex: 1, minWidth: 0, fontSize: 11.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={member.taskLabel}>
            {member.taskLabel}
          </span>
          <span style={{ fontSize: 10, color: 'var(--lk-fg-4)', whiteSpace: 'nowrap' }}>{member.stepName}</span>
        </button>
      ))}
    </div>
  );
}

function IntegrateButton({
  data,
  onIntegrate,
  isIntegrating,
  fullWidth = true,
}: {
  data: StepExecutionCardData;
  onIntegrate?: (taskId: string, scopeId: string) => void;
  isIntegrating?: boolean;
  fullWidth?: boolean;
}) {
  const integrateDisabled = Boolean(isIntegrating || data.integration?.pendingFeedback || !data.integration?.scopeId);
  const integrateTitle = data.integration?.pendingFeedback
    ? 'Resolva os comentários de review antes de integrar.'
    : !data.integration?.scopeId
      ? 'Nenhum workspace pendente para integrar.'
      : data.groupMembers?.length
        ? 'Integrar alterações conjuntas ao código original'
        : 'Integrar alterações ao código original';

  return (
    <Button
      variant="default"
      size="sm"
      fullWidth={fullWidth}
      leftIcon={<Icon name="Git" size="sm" />}
      disabled={integrateDisabled}
      title={integrateTitle}
      aria-label={`Integrar task ${data.taskLabel}`}
      onClick={(event) => {
        event.stopPropagation();
        if (!data.integration?.scopeId) return;
        onIntegrate?.(data.taskId, data.integration.scopeId);
      }}
    >
      {isIntegrating ? 'Integrando…' : 'Integrar'}
    </Button>
  );
}

function ExecutionCard({ data, variant = 'full', onOpen, onOpenMember, onRetry, onCancel, onIntegrate, isActionPending, isIntegrating }: ExecutionCardProps) {
  const isMonitor = variant === 'monitor';
  const canCancel = !isMonitor && (data.status === 'running' || data.status === 'queued');
  const canRetry = !isMonitor && (data.status === 'error' || data.status === 'skipped');
  const showIntegrateButton = Boolean(
    onIntegrate && data.status === 'done' && data.stepId !== INTEGRATED_KANBAN_COLUMN_STEP_ID && !data.integration?.integrated,
  );
  const validationLabel = data.validationStatus === 'approved' ? 'validado' : data.validationStatus === 'changes_requested' ? 'ajustes' : 'pendente';
  const preview = !isMonitor && (data.output?.trim() ? data.output : data.input?.trim() ? data.input : null);
  const previewLabel = data.output?.trim() ? 'Saída' : 'Entrada';
  const statusLabel = data.status === 'running' ? 'em execução' : data.status === 'done' ? 'concluída' : data.status === 'error' ? 'com erro' : data.status;
  const openLabel = onOpen
    ? isMonitor
      ? `Abrir histórico da task ${data.taskLabel}, passo ${data.stepName}, ${statusLabel}`
      : `Abrir execução ${data.taskLabel}`
    : `Execução ${data.taskLabel}`;

  if (isMonitor) {
    return (
      <div
        style={{
          width: '100%',
          border: `1px solid ${data.status === 'error' ? 'color-mix(in srgb, var(--lk-err) 55%, var(--lk-border))' : 'var(--lk-border)'}`,
          borderRadius: 8,
          background: 'var(--lk-bg)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          padding: '9px 10px',
          boxShadow: data.status === 'running' ? '0 0 0 2px var(--lk-run-soft)' : 'none',
        }}
      >
        <button
          type="button"
          onClick={onOpen}
          aria-label={openLabel}
          disabled={!onOpen}
          style={{
            width: '100%',
            border: 0,
            background: 'transparent',
            color: 'inherit',
            padding: 0,
            cursor: onOpen ? 'pointer' : 'default',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            textAlign: 'left',
            fontFamily: 'inherit',
          }}
        >
          <Dot status={STATUS_DOT[data.status]} ariaLabel={`Status ${data.status}`} />
          <span
            style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            title={data.taskLabel}
          >
            {data.taskLabel}
          </span>
        </button>
        {data.groupMembers && data.groupMembers.length > 0 && (
          <GroupMembersSection members={data.groupMembers} onOpenMember={onOpenMember} parent={data} />
        )}
        {showIntegrateButton && <IntegrateButton data={data} onIntegrate={onIntegrate} isIntegrating={isIntegrating} />}
      </div>
    );
  }

  return (
    <div
      aria-busy={isActionPending || isIntegrating || undefined}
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

      {data.groupMembers && data.groupMembers.length > 0 && (
        <div style={{ padding: '0 10px 8px' }}>
          <GroupMembersSection members={data.groupMembers} onOpenMember={onOpenMember} parent={data} />
        </div>
      )}

      {(canCancel || canRetry || showIntegrateButton) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '0 10px 10px' }}>
          {showIntegrateButton && <IntegrateButton data={data} onIntegrate={onIntegrate} isIntegrating={isIntegrating} />}
          {(canCancel || canRetry) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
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
      )}
    </div>
  );
}

interface TaskLaunchFlyAnimationProps {
  text: string;
  from: DOMRect;
  to: DOMRect;
  onDone: () => void;
}

export function TaskLaunchFlyAnimation({ text, from, to, onDone }: TaskLaunchFlyAnimationProps) {
  const [style, setStyle] = useState<CSSProperties>(() => ({
    position: 'fixed',
    left: from.left,
    top: from.top,
    width: from.width,
    zIndex: 200,
    pointerEvents: 'none',
    opacity: 1,
    transform: 'translate(0, 0) scale(1)',
    transition: 'none',
  }));

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) {
      onDone();
      return;
    }

    const targetLeft = to.left + to.width * 0.08;
    const targetTop = to.top + 28;
    const deltaX = targetLeft - from.left;
    const deltaY = targetTop - from.top;

    const frame = window.requestAnimationFrame(() => {
      setStyle({
        position: 'fixed',
        left: from.left,
        top: from.top,
        width: Math.min(from.width, 320),
        zIndex: 200,
        pointerEvents: 'none',
        opacity: 0,
        transform: `translate(${deltaX}px, ${deltaY}px) scale(0.82)`,
        transition: 'transform 620ms cubic-bezier(0.22, 1, 0.36, 1), opacity 620ms ease',
      });
    });

    const timer = window.setTimeout(onDone, 680);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [from.left, from.top, from.width, onDone, to.left, to.top, to.width]);

  return (
    <div style={style} aria-hidden="true">
      <div
        style={{
          border: '1px solid var(--lk-border)',
          borderRadius: 8,
          background: 'var(--lk-panel)',
          boxShadow: 'var(--lk-sh-2)',
          padding: '8px 10px',
          fontSize: 12,
          lineHeight: 1.4,
          color: 'var(--lk-fg)',
          overflow: 'hidden',
          display: '-webkit-box',
          // biome-ignore lint/style/useNamingConvention: CSS vendor prefix
          WebkitLineClamp: 3,
          // biome-ignore lint/style/useNamingConvention: CSS vendor prefix
          WebkitBoxOrient: 'vertical',
        }}
      >
        {text}
      </div>
    </div>
  );
}
