import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/response-dtos/agency.response-dto';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/response-dtos/step.response-dto';
import { RunColumn, type RunColumnData } from './RunColumn';
import type { StepCardData } from './StepCard';
import { StreamDrawer } from './StreamDrawer';

/**
 * Client-side task shape — mirrors the server `TaskResponse` but uses
 * `createdAt: string` because tRPC does NOT re-apply zod's `coerce.date()` on
 * the wire; dates come back as ISO strings.
 */
interface TaskLike {
  id: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  input: string | null;
  output?: string | null;
  agencyId?: string | null;
  stepId?: string | null;
  completedStepIds?: string[] | null | undefined;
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

export interface ExecutionTabProps {
  agency: AgencyResponse;
}

interface OpenStepContext {
  taskId: string;
  step: StepCardData;
}

/**
 * Maps `TaskStatusEnum` to the StatusChip's `StatusKind`.
 *
 * Mapping:
 * - pending   → queued
 * - running   → running
 * - completed → done
 * - failed    → error
 * - cancelled → skipped (StatusKind has no dedicated cancelled chip yet)
 */
function mapTaskStatus(status: TaskLike['status']): StatusKind {
  if (status === 'pending') return 'queued';
  if (status === 'running') return 'running';
  if (status === 'completed') return 'done';
  if (status === 'cancelled') return 'skipped';
  return 'error';
}

/**
 * Builds the "synthetic step overlay" from the agency's declared steps
 * merged with the task's status.
 *
 * The task schema (Round 2) does NOT contain a `steps[]` array; each task
 * points at one `stepId` (or is agency-scoped via `agencyId`). To give the
 * user the mock's Kanban-of-steps view we render the agency's step list as
 * the column's rows, marking:
 *   - the task's current step (`task.stepId`)       → task status
 *   - steps in `completedStepIds`                    → done
 *   - the rest                                        → queued
 *   - if the task is `failed` we mark the current one → error
 */
function buildStepCards(task: TaskLike, steps: StepResponse[], agentMap: Map<string, AgentResponse>): StepCardData[] {
  const completed = new Set<string>(task.completedStepIds ?? []);
  const mappedStatus = mapTaskStatus(task.status);

  return steps.map((step) => {
    let status: StatusKind;
    if (completed.has(step.id)) {
      status = 'done';
    } else if (task.stepId === step.id) {
      status = mappedStatus;
    } else if (task.status === 'completed') {
      status = 'done';
    } else if (task.status === 'failed' || task.status === 'cancelled') {
      status = 'skipped';
    } else {
      status = 'queued';
    }

    const agent = step.agentId ? agentMap.get(step.agentId) : undefined;
    return {
      key: `${task.id}:${step.id}`,
      stepName: step.name,
      agentName: agent?.name ?? null,
      agentId: step.agentId ?? null,
      status,
      error: task.status === 'failed' && task.stepId === step.id ? (task.output ?? 'Erro na execução') : null,
    };
  });
}

function toShortId(taskId: string): string {
  return `t_${taskId.slice(0, 6)}`;
}

function toStartedLabel(createdAt: Date | string): string {
  const d = typeof createdAt === 'string' ? new Date(createdAt) : createdAt;
  const diffMs = Date.now() - d.getTime();
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'agora mesmo';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours}h`;
  const days = Math.floor(hours / 24);
  return `há ${days}d`;
}

function toRunStatus(status: TaskLike['status']): RunColumnData['status'] {
  if (status === 'completed') return 'done';
  if (status === 'running') return 'running';
  if (status === 'failed') return 'error';
  if (status === 'cancelled') return 'cancelled';
  return 'queued';
}

/**
 * ExecutionTab — horizontal kanban of task runs for one agency. Receives
 * initial list from `tasksRouter.queryTasksByAgency` and subscribes to
 * `tasksRouter.subscribeToTasks` for live updates.
 */
export function ExecutionTab({ agency }: ExecutionTabProps) {
  const utils = trpc.useUtils();
  const tasksQuery = trpc.tasksRouter.queryTasksByAgency.useQuery({ agencyId: agency.id });
  const stepsQuery = trpc.stepRouter.queryStepsByAgency.useQuery(agency.id);
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();

  const retryMutation = trpc.tasksRouter.retryTask.useMutation({
    onSuccess: () => utils.tasksRouter.queryTasksByAgency.invalidate({ agencyId: agency.id }),
  });
  const cancelMutation = trpc.tasksRouter.cancelTask.useMutation({
    onSuccess: () => utils.tasksRouter.queryTasksByAgency.invalidate({ agencyId: agency.id }),
  });

  // Live task updates — invalidate the list query so counts stay in sync.
  trpc.tasksRouter.subscribeToTasks.useSubscription(
    { agencyId: agency.id },
    {
      onData: () => {
        utils.tasksRouter.queryTasksByAgency.invalidate({ agencyId: agency.id });
      },
    },
  );

  const [open, setOpen] = useState<OpenStepContext | null>(null);

  const agentMap = useMemo(() => {
    const map = new Map<string, AgentResponse>();
    for (const a of agentsQuery.data ?? []) map.set(a.id, a);
    return map;
  }, [agentsQuery.data]);

  const tasks = tasksQuery.data ?? [];
  const steps = stepsQuery.data ?? [];

  const runs: RunColumnData[] = useMemo(() => {
    const typed = tasks as unknown as TaskLike[];
    return [...typed]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((task) => ({
        taskId: task.id,
        label: task.input ?? agency.name,
        shortId: toShortId(task.id),
        startedLabel: toStartedLabel(task.createdAt),
        status: toRunStatus(task.status),
        steps: buildStepCards(task, steps, agentMap),
      }));
  }, [tasks, steps, agentMap, agency.name]);

  const running = runs.filter((r) => r.status === 'running').length;
  const done = runs.filter((r) => r.status === 'done').length;
  const errored = runs.filter((r) => r.status === 'error').length;

  // Find the status of the currently-open step for the drawer header.
  const openStatus: StatusKind | undefined = useMemo(() => {
    if (!open) return undefined;
    const task = (tasks as unknown as TaskLike[]).find((t) => t.id === open.taskId);
    if (!task) return 'queued';
    return mapTaskStatus(task.status);
  }, [open, tasks]);

  return (
    <div style={rootStyle}>
      <div style={metricsBarStyle}>
        <Metric label="Em execução" value={running} dot="run" />
        <Metric label="Concluídas" value={done} dot="ok" />
        <Metric label="Erros" value={errored} dot="err" />
        <div style={{ flex: 1 }} />
        <Button size="sm" leftIcon={<Icon name="Filter" size="sm" />}>
          Filtros
        </Button>
        <Button size="sm" iconOnly leftIcon={<Icon name="Refresh" size="sm" />} onClick={() => tasksQuery.refetch()} aria-label="Recarregar" />
      </div>
      <div style={kanbanStyle}>
        {runs.length === 0 && (
          <div style={{ margin: 'auto', color: 'var(--lk-fg-3)', fontSize: 12.5 }}>Nenhuma execução recente. Dispare "Nova execução" pra começar.</div>
        )}
        {runs.map((run) => (
          <RunColumn
            key={run.taskId}
            data={run}
            onOpenStep={(step) => setOpen({ taskId: run.taskId, step })}
            onRetry={() => retryMutation.mutate({ id: run.taskId })}
            onCancel={() => cancelMutation.mutate({ id: run.taskId })}
            isActionPending={retryMutation.isPending || cancelMutation.isPending}
          />
        ))}
      </div>
      {open && openStatus && (
        <StreamDrawer
          taskId={open.taskId}
          stepName={open.step.stepName}
          agentName={open.step.agentName}
          agentId={open.step.agentId}
          status={openStatus}
          onClose={() => setOpen(null)}
        />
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
