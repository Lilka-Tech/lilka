import type { StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import type { RunColumnData, StepExecutionCardData } from './RunColumn';

export type TaskStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
export type StepExecutionStatus = 'running' | 'completed' | 'failed' | 'skipped';
export type ValidationStatus = 'pending' | 'approved' | 'changes_requested';

export interface StepExecutionRecord {
  stepId: string;
  stepName: string;
  parentStepId?: string | null;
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

export interface AgentVersionSnapshot {
  stepId: string;
  agentId: string | null;
  agentName: string | null;
  agentVersionId?: string | null;
  agentVersionLabel?: string | null;
}

export interface TaskLike {
  id: string;
  status: TaskStatus;
  input: string | null;
  output?: string | null;
  agencyId?: string | null;
  stepId?: string | null;
  startStepId?: string | null;
  targetStepId?: string | null;
  completedStepIds?: string[] | null | undefined;
  stepExecutions?: StepExecutionRecord[] | null | undefined;
  agencyVersionId?: string | null;
  agencyVersionLabel?: string | null;
  agentVersions?: AgentVersionSnapshot[] | null | undefined;
  createdAt: string | Date;
}

export function mapTaskStatus(status: TaskStatus): StatusKind {
  if (status === 'pending') return 'queued';
  if (status === 'running') return 'running';
  if (status === 'completed') return 'done';
  if (status === 'cancelled') return 'skipped';
  return 'error';
}

export function toShortId(taskId: string): string {
  return `t_${taskId.slice(0, 6)}`;
}

export function toStartedLabel(createdAt: Date | string): string {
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

export function taskLabel(task: TaskLike, agencyName: string): string {
  const input = task.input?.trim();
  if (!input) return agencyName;
  return input.length > 58 ? `${input.slice(0, 55)}...` : input;
}

export function latestRecordForStep(task: TaskLike, stepId: string): StepExecutionRecord | undefined {
  return [...(task.stepExecutions ?? [])].reverse().find((item) => item.stepId === stepId);
}

export function mapStepExecutionStatus(status: StepExecutionStatus): StatusKind {
  if (status === 'completed') return 'done';
  if (status === 'running') return 'running';
  if (status === 'failed') return 'error';
  return 'skipped';
}

export function buildCardForStep(task: TaskLike, step: StepResponse, agent: AgentResponse | undefined, agencyName: string): StepExecutionCardData {
  const record = latestRecordForStep(task, step.id);
  const agentVersion = task.agentVersions?.find((item) => item.stepId === step.id);
  let status = record ? mapStepExecutionStatus(record.status) : 'queued';
  if (record?.status === 'completed' && isTaskLiveStatus(task.status)) {
    const hasLaterActivity = (task.stepExecutions ?? []).some((item) => {
      if (item.stepId === step.id) return false;
      if (item.status === 'running' || item.status === 'failed') return true;
      const itemStarted = Date.parse(item.startedAt ?? item.completedAt ?? '');
      const recordCompleted = Date.parse(record.completedAt ?? record.startedAt ?? '');
      return Number.isFinite(itemStarted) && Number.isFinite(recordCompleted) && itemStarted > recordCompleted;
    });
    if (!hasLaterActivity) status = 'running';
  }
  const output = record?.output ?? (task.stepId === step.id ? (task.output ?? null) : null);
  const validationStatus = record?.validation?.status ?? 'pending';

  return {
    key: `${task.id}:${step.id}`,
    taskId: task.id,
    stepId: step.id,
    attempt: record?.attempt ?? null,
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

export function isTaskLiveStatus(status: TaskStatus | string | null | undefined): boolean {
  return status === 'running' || status === 'pending';
}

export function pickTaskColumnStepId(task: TaskLike, steps: StepResponse[]): string | null {
  if (steps.length === 0) return null;
  const stepIds = new Set(steps.map((step) => step.id));
  if (task.stepId && stepIds.has(task.stepId)) return task.stepId;
  if (task.startStepId && stepIds.has(task.startStepId) && !task.stepExecutions?.length) return task.startStepId;
  if (task.targetStepId && stepIds.has(task.targetStepId) && !task.stepExecutions?.length) return task.targetStepId;

  const records = task.stepExecutions ?? [];
  const lastFailed = [...records].reverse().find((record) => record.status === 'failed' && stepIds.has(record.stepId));
  if (lastFailed) return lastFailed.stepId;

  const lastRunning = [...records].reverse().find((record) => record.status === 'running' && stepIds.has(record.stepId));
  if (lastRunning) return lastRunning.stepId;

  if (isTaskLiveStatus(task.status)) {
    for (const step of steps) {
      const record = latestRecordForStep(task, step.id);
      if (!record) return step.id;
      if (record.status === 'running' || record.status === 'failed') return step.id;
    }
  }

  for (let index = records.length - 1; index >= 0; index -= 1) {
    if (stepIds.has(records[index].stepId)) return records[index].stepId;
  }

  const completed = new Set(task.completedStepIds ?? []);
  for (let index = steps.length - 1; index >= 0; index -= 1) {
    if (completed.has(steps[index].id)) return steps[index].id;
  }

  if (task.status === 'completed' && records.length === 0) return null;
  if (task.status === 'completed') return steps.at(-1)?.id ?? null;
  return steps[0].id;
}

export function upsertTaskCache(utils: ReturnType<typeof trpc.useUtils>, agencyId: string, task: TaskLike): void {
  utils.taskRouter.queryTasksByAgency.setData({ agencyId }, (old) => {
    const current = ((old ?? []) as unknown as TaskLike[]).filter((item) => item.id !== task.id);
    return [task, ...current].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()) as never;
  });
}

export function buildColumns(tasks: TaskLike[], steps: StepResponse[], agentMap: Map<string, AgentResponse>, agencyName: string): RunColumnData[] {
  const sortedTasks = [...tasks].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return steps.map((step) => {
    const agent = step.agentId ? agentMap.get(step.agentId) : undefined;
    return {
      stepId: step.id,
      stepName: step.name,
      order: step.order,
      agentName: agent?.name ?? null,
      agentId: step.agentId ?? null,
      executions: sortedTasks.filter((task) => pickTaskColumnStepId(task, steps) === step.id).map((task) => buildCardForStep(task, step, agent, agencyName)),
    };
  });
}

export function computeMetrics(tasks: TaskLike[]): { running: number; done: number; errored: number } {
  return {
    running: tasks.filter((task) => task.status === 'running').length,
    done: tasks.filter((task) => task.status === 'completed').length,
    errored: tasks.filter((task) => task.status === 'failed').length,
  };
}
