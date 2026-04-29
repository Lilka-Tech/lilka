import { type CSSProperties, type ReactNode, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import type { StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/response-dtos/agency.response-dto';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/response-dtos/step.response-dto';
import { RunColumn, type RunColumnData, type StepExecutionCardData } from './RunColumn';

type TaskStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
type StepExecutionStatus = 'running' | 'completed' | 'failed' | 'skipped';
type ValidationStatus = 'pending' | 'approved' | 'changes_requested';

interface StepExecutionRecord {
  stepId: string;
  stepName: string;
  agentId?: string | null;
  agentName?: string | null;
  agentVersionId?: string | null;
  agentVersionLabel?: string | null;
  input: string;
  output?: string | null;
  status: StepExecutionStatus;
  attempt?: number;
  startedAt?: string;
  completedAt?: string;
  validation?: {
    status: ValidationStatus;
    feedback?: string;
    updatedAt?: string;
  };
}

interface AgentVersionSnapshot {
  stepId: string;
  agentId: string | null;
  agentName: string | null;
  agentVersionId?: string | null;
  agentVersionLabel?: string | null;
}

interface TaskLike {
  id: string;
  status: TaskStatus;
  input: string | null;
  output?: string | null;
  agencyId?: string | null;
  stepId?: string | null;
  completedStepIds?: string[] | null | undefined;
  stepExecutions?: StepExecutionRecord[] | null | undefined;
  agencyVersionId?: string | null;
  agencyVersionLabel?: string | null;
  agentVersions?: AgentVersionSnapshot[] | null | undefined;
  createdAt: string | Date;
}

const rootStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  position: 'relative',
};

const metricsBarStyle: CSSProperties = {
  display: 'flex',
  gap: 14,
  padding: '12px 20px',
  borderBottom: '1px solid var(--lk-border)',
  alignItems: 'center',
};

const kanbanStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  gap: 14,
  padding: 20,
  overflowX: 'auto',
  minHeight: 0,
  background: 'var(--lk-bg)',
};

const drawerBackdropStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.35)',
  display: 'flex',
  justifyContent: 'flex-end',
  zIndex: 50,
};

const drawerStyle: CSSProperties = {
  width: 560,
  maxWidth: '95vw',
  height: '100%',
  background: 'var(--lk-panel)',
  borderLeft: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  boxShadow: 'var(--lk-sh-pop)',
  position: 'relative',
  zIndex: 1,
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

const codeBlockStyle: CSSProperties = {
  minHeight: 120,
  maxHeight: 220,
  overflow: 'auto',
  whiteSpace: 'pre-wrap',
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 11.5,
  lineHeight: 1.55,
  color: 'var(--lk-fg-2)',
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: 10,
};

export interface ExecutionTabProps {
  agency: AgencyResponse;
}

interface OpenExecutionContext {
  card: StepExecutionCardData;
  task: TaskLike;
}

function mapTaskStatus(status: TaskStatus): StatusKind {
  if (status === 'pending') return 'queued';
  if (status === 'running') return 'running';
  if (status === 'completed') return 'done';
  if (status === 'cancelled') return 'skipped';
  return 'error';
}

function mapStepStatus(status: StepExecutionStatus): StatusKind {
  if (status === 'completed') return 'done';
  if (status === 'running') return 'running';
  if (status === 'failed') return 'error';
  return 'skipped';
}

function toShortId(taskId: string): string {
  return `t_${taskId.slice(0, 6)}`;
}

function toStartedLabel(createdAt: Date | string): string {
  const date = typeof createdAt === 'string' ? new Date(createdAt) : createdAt;
  const diffMs = Date.now() - date.getTime();
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'agora mesmo';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours}h`;
  const days = Math.floor(hours / 24);
  return `há ${days}d`;
}

function taskLabel(task: TaskLike, agencyName: string): string {
  const input = task.input?.trim();
  if (!input) return agencyName;
  return input.length > 58 ? `${input.slice(0, 55)}...` : input;
}

function buildCardForStep(
  task: TaskLike,
  step: StepResponse,
  stepIndex: number,
  agent: AgentResponse | undefined,
  agencyName: string,
): StepExecutionCardData | null {
  const record = task.stepExecutions?.find((item) => item.stepId === step.id);
  const agentVersion = task.agentVersions?.find((item) => item.stepId === step.id);
  const completed = new Set(task.completedStepIds ?? []);
  const isFirstPendingStep = task.status === 'pending' && stepIndex === 0 && !task.stepId;

  if (!record && !completed.has(step.id) && task.stepId !== step.id && !isFirstPendingStep && !(task.status === 'completed' && !task.stepExecutions?.length)) {
    return null;
  }

  const status = record ? mapStepStatus(record.status) : task.stepId === step.id || isFirstPendingStep ? mapTaskStatus(task.status) : 'done';
  const output = record?.output ?? (task.stepId === step.id ? (task.output ?? null) : null);
  const validationStatus = record?.validation?.status ?? 'pending';

  return {
    key: `${task.id}:${step.id}`,
    taskId: task.id,
    stepId: step.id,
    stepName: step.name,
    taskLabel: taskLabel(task, agencyName),
    shortId: toShortId(task.id),
    startedLabel: toStartedLabel(task.createdAt),
    status,
    input: record?.input ?? task.input ?? null,
    output,
    error: status === 'error' ? (output ?? 'Erro na execução') : null,
    agentName: record?.agentName ?? agentVersion?.agentName ?? agent?.name ?? null,
    agentId: record?.agentId ?? agentVersion?.agentId ?? step.agentId ?? null,
    agencyVersionLabel: task.agencyVersionLabel ?? 'draft',
    agentVersionLabel: record?.agentVersionLabel ?? agentVersion?.agentVersionLabel ?? null,
    validationStatus,
  };
}

export function ExecutionTab({ agency }: ExecutionTabProps) {
  const utils = trpc.useUtils();
  const tasksQuery = trpc.tasksRouter.queryTasksByAgency.useQuery({ agencyId: agency.id });
  const stepsQuery = trpc.stepRouter.queryStepsByAgency.useQuery(agency.id);
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const [open, setOpen] = useState<OpenExecutionContext | null>(null);

  const retryMutation = trpc.tasksRouter.retryTask.useMutation({
    onSuccess: () => utils.tasksRouter.queryTasksByAgency.invalidate({ agencyId: agency.id }),
  });
  const cancelMutation = trpc.tasksRouter.cancelTask.useMutation({
    onSuccess: () => utils.tasksRouter.queryTasksByAgency.invalidate({ agencyId: agency.id }),
  });
  const updateTaskMutation = trpc.tasksRouter.updateTask.useMutation({
    onSuccess: () => {
      void utils.tasksRouter.queryTasksByAgency.invalidate({ agencyId: agency.id });
    },
  });

  trpc.tasksRouter.subscribeToTasks.useSubscription(
    { agencyId: agency.id },
    {
      onData: () => {
        void utils.tasksRouter.queryTasksByAgency.invalidate({ agencyId: agency.id });
      },
    },
  );

  const agentMap = useMemo(() => {
    const map = new Map<string, AgentResponse>();
    for (const agent of agentsQuery.data ?? []) map.set(agent.id, agent);
    return map;
  }, [agentsQuery.data]);

  const tasks = (tasksQuery.data ?? []) as unknown as TaskLike[];
  const steps = useMemo(() => [...((stepsQuery.data ?? []) as StepResponse[])].sort((a, b) => a.order - b.order), [stepsQuery.data]);

  const columns: RunColumnData[] = useMemo(() => {
    const sortedTasks = [...tasks].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return steps.map((step, index) => {
      const agent = step.agentId ? agentMap.get(step.agentId) : undefined;
      return {
        stepId: step.id,
        stepName: step.name,
        order: step.order,
        agentName: agent?.name ?? null,
        agentId: step.agentId ?? null,
        executions: sortedTasks
          .map((task) => buildCardForStep(task, step, index, agent, agency.name))
          .filter((card): card is StepExecutionCardData => Boolean(card)),
      };
    });
  }, [tasks, steps, agentMap, agency.name]);

  const running = tasks.filter((task) => task.status === 'running').length;
  const done = tasks.filter((task) => task.status === 'completed').length;
  const errored = tasks.filter((task) => task.status === 'failed').length;

  const handleSaveValidation = (card: StepExecutionCardData, task: TaskLike, status: ValidationStatus, feedback: string) => {
    const existing = [...(task.stepExecutions ?? [])];
    const index = existing.findIndex((record) => record.stepId === card.stepId);
    const nextRecord: StepExecutionRecord = {
      ...(index >= 0
        ? existing[index]
        : {
            stepId: card.stepId,
            stepName: card.stepName,
            agentId: card.agentId,
            agentName: card.agentName,
            agentVersionLabel: card.agentVersionLabel,
            input: card.input ?? '',
            output: card.output,
            status: card.status === 'done' ? 'completed' : card.status === 'error' ? 'failed' : card.status === 'running' ? 'running' : 'skipped',
          }),
      validation: { status, feedback, updatedAt: new Date().toISOString() },
    };
    if (index >= 0) existing[index] = nextRecord;
    else existing.push(nextRecord);
    updateTaskMutation.mutate({ id: task.id, stepExecutions: existing });
  };

  return (
    <div style={rootStyle}>
      <div style={metricsBarStyle}>
        <Metric label="Em execução" value={running} dot="run" />
        <Metric label="Concluídas" value={done} dot="ok" />
        <Metric label="Erros" value={errored} dot="err" />
        <Metric label="Passos" value={steps.length} />
        <div style={{ flex: 1 }} />
        <Button size="sm" leftIcon={<Icon name="Filter" size="sm" />}>
          Filtros
        </Button>
        <Button size="sm" iconOnly leftIcon={<Icon name="Refresh" size="sm" />} onClick={() => tasksQuery.refetch()} aria-label="Recarregar" />
      </div>
      <div style={kanbanStyle}>
        {steps.length === 0 && <div style={{ margin: 'auto', color: 'var(--lk-fg-3)', fontSize: 12.5 }}>Nenhum passo definido para esta agência.</div>}
        {columns.map((column) => (
          <RunColumn
            key={column.stepId}
            data={column}
            onOpenExecution={(card) => {
              const task = tasks.find((item) => item.id === card.taskId);
              if (task) setOpen({ card, task });
            }}
            onRetry={(taskId) => retryMutation.mutate({ id: taskId })}
            onCancel={(taskId) => cancelMutation.mutate({ id: taskId })}
            isActionPending={retryMutation.isPending || cancelMutation.isPending}
          />
        ))}
      </div>
      {open && (
        <StepExecutionDrawer context={open} isSaving={updateTaskMutation.isPending} onSaveValidation={handleSaveValidation} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}

interface MetricProps {
  label: string;
  value: string | number;
  dot?: 'run' | 'ok' | 'err';
  mono?: boolean;
}

function Metric({ label, value, dot, mono }: MetricProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>{label}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        {dot && <span className={`lk-dot lk-${dot}`} />}
        <span
          style={{
            fontSize: 14,
            fontWeight: 600,
            fontFamily: mono ? 'var(--lk-ff-mono)' : 'inherit',
          }}
        >
          {value}
        </span>
      </div>
    </div>
  );
}

interface StepExecutionDrawerProps {
  context: OpenExecutionContext;
  isSaving: boolean;
  onSaveValidation: (card: StepExecutionCardData, task: TaskLike, status: ValidationStatus, feedback: string) => void;
  onClose: () => void;
}

function StepExecutionDrawer({ context, isSaving, onSaveValidation, onClose }: StepExecutionDrawerProps) {
  const record = context.task.stepExecutions?.find((item) => item.stepId === context.card.stepId);
  const [validationStatus, setValidationStatus] = useState<ValidationStatus>(record?.validation?.status ?? context.card.validationStatus);
  const [feedback, setFeedback] = useState(record?.validation?.feedback ?? '');

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div style={drawerBackdropStyle}>
      <button type="button" aria-label="Fechar detalhes da execução" onClick={onClose} style={backdropButtonStyle} />
      <div style={drawerStyle} role="dialog" aria-modal="true" aria-label="Detalhes da execução do passo">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-border)' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 13 }}>{context.card.stepName}</div>
            <div className="lk-mono" style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>
              {context.card.shortId} · agência {context.card.agencyVersionLabel ?? 'draft'} · agente {context.card.agentVersionLabel ?? 'draft'}
            </div>
          </div>
          <div style={{ flex: 1 }} />
          <Button variant="ghost" size="sm" iconOnly leftIcon={<Icon name="X" size="sm" />} onClick={onClose} aria-label="Fechar" />
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Section title="Input">
            <div style={codeBlockStyle}>{context.card.input || 'Sem input registrado para este passo.'}</div>
          </Section>

          <Section title="Output">
            <div style={codeBlockStyle}>{context.card.output || 'Sem output registrado para este passo.'}</div>
          </Section>

          <Section title="Validação">
            <div style={{ display: 'grid', gridTemplateColumns: '160px 1fr', gap: 8 }}>
              <select value={validationStatus} onChange={(event) => setValidationStatus(event.target.value as ValidationStatus)} style={inputStyle}>
                <option value="pending">Pendente</option>
                <option value="approved">Aprovado</option>
                <option value="changes_requested">Pedir ajustes</option>
              </select>
              <textarea
                value={feedback}
                onChange={(event) => setFeedback(event.target.value)}
                placeholder="Feedback para melhorar este item numa próxima execução."
                style={{ ...inputStyle, minHeight: 86, height: 'auto', padding: '8px 10px', resize: 'vertical', lineHeight: 1.45 }}
              />
            </div>
          </Section>
        </div>

        <div style={{ padding: 12, borderTop: '1px solid var(--lk-border)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button
            size="sm"
            leftIcon={<Icon name="Copy" size="sm" />}
            onClick={() => copyText([context.card.input, context.card.output].filter(Boolean).join('\n\n'))}
          >
            Copiar
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Icon name="Check" size="sm" />}
            disabled={isSaving}
            onClick={() => onSaveValidation(context.card, context.task, validationStatus, feedback)}
          >
            Salvar validação
          </Button>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0.6, color: 'var(--lk-fg-4)', fontWeight: 600, marginBottom: 6 }}>{title}</div>
      {children}
    </div>
  );
}

function copyText(text: string): void {
  if (!text || typeof navigator === 'undefined' || !navigator.clipboard) return;
  navigator.clipboard.writeText(text).catch(() => {});
}
