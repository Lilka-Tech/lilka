import type { INestApplicationContext } from '@nestjs/common';
import type { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { QueryAgenciesUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agencies.use-case';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { TaskCommentService } from '@/server/lilka/task-comments/domain/services/task-comment.service';
import type { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { QueryTaskByIdUseCase } from '@/server/lilka/tasks/domain/use-cases/query-task-by-id.use-case';
import { QueryTaskExecutionTimelineUseCase } from '@/server/lilka/tasks/domain/use-cases/query-task-execution-timeline.use-case';
import { QueryTasksUseCase } from '@/server/lilka/tasks/domain/use-cases/query-tasks.use-case';
import { QueryTasksByAgencyUseCase } from '@/server/lilka/tasks/domain/use-cases/query-tasks-by-agency.use-case';
import { ResolveHumanGateUseCase } from '@/server/lilka/tasks/domain/use-cases/resolve-human-gate.use-case';
import { toDotAgentsSlug } from '@/server/shared/dotagents/dotagents-slug';
import type { UUID } from '@/server/shared/types/uuid';
import { tryWithDaemonOrLocal } from '../../services/cli-daemon-client.service';
import { CLI_EXIT_CODES, CliConfigError, type CliGlobalOptions, type CliIo } from '../../types';
import {
  arrayLength,
  asNullableString,
  asString,
  buildDaemonOptions,
  formatDateIso,
  formatTable,
  isJsonOutput,
  type ManageCommandOptions,
  matchesNamedIdentifier,
  orDash,
  orEmpty,
  orNull,
  parsePositiveInt,
  parseScopedArgs,
  requirePositional,
  resolveOptionalProjectId,
  type ScopedArgValues,
  truncate,
  writeJson,
} from './shared';

interface LineListItem {
  id: string;
  name: string;
  description: string;
  projectId: string | null;
  entryStepId: string | null;
  stepCount: number;
  cloudEnabled: boolean;
}

function serializeLineSummary(line: {
  id: string | number;
  name: string | number;
  description?: unknown;
  projectId?: unknown;
  entryStepId?: unknown;
  steps?: unknown;
  cloudEnabled?: unknown;
}): LineListItem {
  return {
    id: String(line.id),
    name: String(line.name),
    description: asNullableString(line.description) ?? '',
    projectId: asNullableString(line.projectId),
    entryStepId: asNullableString(line.entryStepId),
    stepCount: arrayLength(line.steps),
    cloudEnabled: Boolean(line.cloudEnabled),
  };
}

function writeLinesListOutput(global: CliGlobalOptions, io: CliIo, items: LineListItem[]): void {
  if (isJsonOutput(global)) {
    writeJson(io, { lines: items, count: items.length });
    return;
  }
  if (items.length === 0) {
    io.stdoutWrite('No lines found.\n');
    return;
  }
  io.stdoutWrite(
    `${formatTable(
      ['ID', 'NAME', 'STEPS', 'PROJECT', 'DESCRIPTION'],
      items.map((item) => [item.id, item.name, String(item.stepCount), item.projectId ?? 'global', truncate(item.description, 48)]),
    )}\n`,
  );
}

async function queryLocalLines(app: INestApplicationContext, requestedProject?: string): Promise<LineListItem[]> {
  const projectId = (await resolveOptionalProjectId(app, requestedProject)) as UUID | undefined;
  const list = await app.get(QueryAgenciesUseCase, { strict: false }).execute(projectId);
  return list.map(serializeLineSummary);
}

async function handleLinesList(values: ScopedArgValues, global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const requestedProject = asString(values.project);
  const items = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    daemon: async (client) => {
      const list = requestedProject
        ? await client.lineRouter.queryLinesByProject.query({ projectId: requestedProject })
        : await client.lineRouter.queryLines.query();
      return list.map(serializeLineSummary);
    },
    local: (runtime) => queryLocalLines(runtime.app, requestedProject),
  });
  writeLinesListOutput(global, io, items);
  return CLI_EXIT_CODES.completed;
}

async function findLineByTarget(app: INestApplicationContext, target: string): Promise<AgencyEntity | undefined> {
  const all = await app.get(QueryAgenciesUseCase, { strict: false }).execute();
  const lowered = target.toLowerCase();
  const slug = toDotAgentsSlug(target);
  return all.find((line) => matchesNamedIdentifier(line, target, lowered, slug));
}

function serializeLineStation(step: NonNullable<AgencyEntity['steps']>[number]) {
  return {
    id: step.id,
    name: step.name,
    stepKind: step.stepKind,
    agentId: orNull(step.agentId),
    agentName: step.agent ? step.agent.name : null,
    subAgencyId: orNull(step.subAgencyId),
    parentId: orNull(step.parentId),
    maxRetries: step.maxRetries,
    stationConfig: step.stationConfig ?? undefined,
    allowedNextStepIds: step.allowedNextStepIds ?? [],
    description: orNull(step.description),
  };
}

async function loadLineDetail(app: INestApplicationContext, target: string) {
  const match = await findLineByTarget(app, target);
  if (!match) throw new CliConfigError(`Line "${target}" not found.`, 'LINE_NOT_FOUND');

  const queryById = app.get(QueryAgencyByIdUseCase, { strict: false });
  const full = (await queryById.execute(match.id).catch(() => null)) ?? match;
  const steps = full.steps ?? [];
  const stepNameById = new Map(steps.map((step) => [step.id, step.name]));
  const stations = steps.map(serializeLineStation);
  const routes = stations.flatMap((station) =>
    station.allowedNextStepIds.map((nextId) => ({
      fromStepId: station.id,
      fromStepName: station.name,
      toStepId: nextId,
      toStepName: stepNameById.get(nextId as UUID) ?? nextId,
    })),
  );

  return {
    id: full.id,
    name: full.name,
    description: orEmpty(full.description),
    projectId: orNull(full.projectId),
    entryStepId: orNull(full.entryStepId),
    cloudEnabled: Boolean(full.cloudEnabled),
    stations,
    routes,
  };
}

function formatStationOwner(station: { agentName: string | null; agentId: string | null; subAgencyId: string | null }): string {
  const direct = station.agentName ?? station.agentId;
  if (direct) return direct;
  return station.subAgencyId ? `sub:${station.subAgencyId}` : '-';
}

function formatLineDetailText(detail: Awaited<ReturnType<typeof loadLineDetail>>): string {
  const blocks = [
    `Line:        ${detail.name}`,
    `ID:          ${detail.id}`,
    `Project:     ${detail.projectId ?? 'global'}`,
    `Entry step:  ${orDash(detail.entryStepId)}`,
    `Description: ${orDash(detail.description)}`,
  ];
  if (detail.stations.length > 0) {
    blocks.push(
      '',
      'Stations:',
      formatTable(
        ['ID', 'NAME', 'KIND', 'AGENT', 'NEXT'],
        detail.stations.map((station) => [
          station.id,
          station.name,
          station.stepKind,
          formatStationOwner(station),
          station.allowedNextStepIds.length > 0 ? station.allowedNextStepIds.join(',') : '-',
        ]),
      ),
    );
  }
  if (detail.routes.length > 0) {
    blocks.push('', 'Routes:', ...detail.routes.map((route) => `  ${route.fromStepName} -> ${route.toStepName}`));
  }
  return `${blocks.join('\n')}\n`;
}

async function handleLinesShow(positionals: string[], global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const target = requirePositional(positionals, 1, 'lilka lines show <id|name>');
  const detail = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => loadLineDetail(runtime.app, target),
  });

  if (isJsonOutput(global)) writeJson(io, { line: detail });
  else io.stdoutWrite(formatLineDetailText(detail));
  return CLI_EXIT_CODES.completed;
}

function serializeTaskSummary(task: TaskEntity) {
  return {
    id: task.id,
    status: task.status,
    type: task.type,
    agencyId: orNull(task.agencyId),
    projectId: orNull(task.projectId),
    input: orEmpty(task.input),
    output: orNull(task.output),
    debugTraceId: orNull(task.debugTraceId),
    createdAt: formatDateIso(task.createdAt),
    updatedAt: formatDateIso(task.updatedAt),
  };
}

async function queryTasksByLineIdentifier(app: INestApplicationContext, lineIdentifier: string, statusFilter?: string, limit?: number): Promise<TaskEntity[]> {
  const matchedLine = await findLineByTarget(app, lineIdentifier);
  const agencyId = matchedLine ? matchedLine.id : lineIdentifier;
  const tasks = await app.get(QueryTasksByAgencyUseCase, { strict: false }).execute(agencyId, limit);
  return statusFilter ? tasks.filter((task) => task.status === statusFilter) : tasks;
}

async function queryAllTasksFiltered(app: INestApplicationContext, statusFilter?: string, limit?: number): Promise<TaskEntity[]> {
  const filter = statusFilter ? { status: statusFilter as never } : undefined;
  const rawTasks = await app.get(QueryTasksUseCase, { strict: false }).execute(filter);
  return limit ? rawTasks.slice(0, limit) : rawTasks;
}

async function queryLocalTasks(app: INestApplicationContext, lineIdentifier?: string, statusFilter?: string, limit?: number) {
  const rawTasks = lineIdentifier
    ? await queryTasksByLineIdentifier(app, lineIdentifier, statusFilter, limit)
    : await queryAllTasksFiltered(app, statusFilter, limit);
  return rawTasks.map(serializeTaskSummary);
}

function writeTasksListOutput(global: CliGlobalOptions, io: CliIo, tasks: Array<ReturnType<typeof serializeTaskSummary>>): void {
  if (isJsonOutput(global)) {
    writeJson(io, { tasks, count: tasks.length });
    return;
  }
  if (tasks.length === 0) {
    io.stdoutWrite('No tasks found.\n');
    return;
  }
  io.stdoutWrite(
    `${formatTable(
      ['ID', 'STATUS', 'TYPE', 'LINE', 'INPUT'],
      tasks.map((task) => [task.id, task.status, task.type, orDash(task.agencyId), truncate(task.input, 48)]),
    )}\n`,
  );
}

async function handleLinesTasks(
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
): Promise<number> {
  const lineIdentifier = positionals[1];
  const statusFilter = asString(values.status);
  const limit = parsePositiveInt(asString(values.limit), '--limit');

  const tasks = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => queryLocalTasks(runtime.app, lineIdentifier, statusFilter, limit),
  });
  writeTasksListOutput(global, io, tasks);
  return CLI_EXIT_CODES.completed;
}

async function exportTaskTraceSummary(app: INestApplicationContext, debugTraceId: string | null | undefined) {
  if (!debugTraceId) return null;
  const exported = await app
    .get(ExecutionTraceService, { strict: false })
    .exportFullExecution(debugTraceId)
    .catch(() => null);
  return exported ? exported.summary : null;
}

async function loadTaskLogs(app: INestApplicationContext, taskId: string, limit: number) {
  const timeline = await app.get(QueryTaskExecutionTimelineUseCase, { strict: false }).execute(taskId);
  if (!timeline) throw new CliConfigError(`Task "${taskId}" not found.`, 'TASK_NOT_FOUND');

  const commentPage = await app
    .get(TaskCommentService, { strict: false })
    .list({ taskId, limit })
    .catch(() => ({ comments: [], nextCursor: null }));
  const traceSummary = await exportTaskTraceSummary(app, timeline.task.debugTraceId);

  return {
    task: serializeTaskSummary(timeline.task),
    isLive: timeline.isLive,
    events: timeline.events,
    comments: commentPage.comments.map((comment) => ({
      id: comment.id,
      stepId: orNull(comment.stepId),
      attempt: orNull(comment.attempt),
      authorType: comment.authorType,
      authorName: orNull(comment.authorName),
      body: comment.body,
      createdAt: formatDateIso(comment.createdAt),
    })),
    traceSummary,
    messagesCount: timeline.messages.length,
  };
}

function formatTaskEventLine(event: { createdAt: string; kind: string; stepName?: string | null; error?: string | null }): string {
  const label = event.stepName ? `${event.kind} [${event.stepName}]` : event.kind;
  const errorSuffix = event.error ? ` — ${event.error}` : '';
  return `  ${event.createdAt}  ${label}${errorSuffix}`;
}

function formatTaskLogsText(logs: Awaited<ReturnType<typeof loadTaskLogs>>): string {
  const outputLines = [
    `Task:   ${logs.task.id} (${logs.task.status})`,
    `Line:   ${orDash(logs.task.agencyId)}`,
    `Trace:  ${orDash(logs.task.debugTraceId)}`,
    `Events: ${logs.events.length}`,
    ...logs.events.map(formatTaskEventLine),
  ];
  if (logs.comments.length > 0) {
    outputLines.push('', `Comments (${logs.comments.length}):`);
    for (const comment of logs.comments) {
      outputLines.push(`  [${comment.authorName ?? comment.authorType}] ${truncate(comment.body, 120)}`);
    }
  }
  return `${outputLines.join('\n')}\n`;
}

async function handleLinesLogs(
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
): Promise<number> {
  const taskId = requirePositional(positionals, 1, 'lilka lines logs <taskId> [--limit <n>]');
  const limit = parsePositiveInt(asString(values.limit), '--limit') ?? 50;

  const logs = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => loadTaskLogs(runtime.app, taskId, limit),
  });

  if (isJsonOutput(global)) writeJson(io, logs);
  else io.stdoutWrite(formatTaskLogsText(logs));
  return CLI_EXIT_CODES.completed;
}

type LineActionHandler = (
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
) => Promise<number>;

async function loadHumanGateReview(app: INestApplicationContext, taskId: string, limit: number) {
  const task = await app.get(QueryTaskByIdUseCase, { strict: false }).execute(taskId);
  if (!task) throw new CliConfigError(`Task "${taskId}" not found.`, 'TASK_NOT_FOUND');
  const commentPage = await app
    .get(TaskCommentService, { strict: false })
    .list({ taskId, limit })
    .catch(() => ({ comments: [], nextCursor: null }));
  return {
    task: serializeTaskSummary(task),
    waitingForHuman: task.status === 'waiting_human' && Boolean(task.pendingHumanGate),
    pendingHumanGate: task.pendingHumanGate ?? null,
    comments: commentPage.comments.map((comment) => ({
      id: comment.id,
      stepId: orNull(comment.stepId),
      authorType: comment.authorType,
      authorName: orNull(comment.authorName),
      body: comment.body,
      createdAt: formatDateIso(comment.createdAt),
    })),
  };
}

function formatHumanGateReviewText(review: Awaited<ReturnType<typeof loadHumanGateReview>>): string {
  const lines = [`Task:   ${review.task.id} (${review.task.status})`, `Line:   ${orDash(review.task.agencyId)}`];
  const gate = review.pendingHumanGate;
  if (!gate) {
    lines.push('Gate:   none (task is not currently waiting at a human gate)');
    return `${lines.join('\n')}\n`;
  }
  lines.push(
    `Gate:   ${gate.stepName} (${gate.stepId})`,
    `Paused: ${gate.pausedAt}`,
    ...(gate.stepDescription ? [`Goal:   ${gate.stepDescription}`] : []),
    '',
    `Received handoff${gate.receivedHandoff.fromStationName ? ` (from ${gate.receivedHandoff.fromStationName})` : ''}:`,
    gate.receivedHandoff.instruction,
    ...(gate.receivedHandoff.observations ? ['', `Observations:\n${gate.receivedHandoff.observations}`] : []),
    ...(gate.receivedHandoff.artifacts?.length ? ['', `Artifacts: ${gate.receivedHandoff.artifacts.join(', ')}`] : []),
    ...(gate.receivedHandoff.verification ? ['', `Verification:\n${gate.receivedHandoff.verification}`] : []),
    '',
    'Allowed destinations:',
    formatTable(
      ['ID', 'NAME', 'KIND', 'DIRECTION'],
      gate.destinations.map((dest) => [dest.id, dest.name, dest.stepKind, dest.isTerminal ? 'terminal' : dest.isReturn ? 'return' : 'forward']),
    ),
  );
  if (review.comments.length > 0) {
    lines.push('', `Comments (${review.comments.length}):`);
    for (const comment of review.comments) {
      lines.push(`  [${comment.authorName ?? comment.authorType}] ${truncate(comment.body, 140)}`);
    }
  }
  lines.push('', `Resolve with: lilka lines send-task ${review.task.id} --target <id|name> --instruction "<message>"`);
  return `${lines.join('\n')}\n`;
}

async function handleLinesReview(
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
): Promise<number> {
  const taskId = requirePositional(positionals, 1, 'lilka lines review <taskId> [--limit <n>]');
  const limit = parsePositiveInt(asString(values.limit), '--limit') ?? 20;
  const review = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: (runtime) => loadHumanGateReview(runtime.app, taskId, limit),
  });
  if (isJsonOutput(global)) writeJson(io, review);
  else io.stdoutWrite(formatHumanGateReviewText(review));
  return CLI_EXIT_CODES.completed;
}

function parseArtifactsFlag(raw: string | undefined): string[] | undefined {
  if (!raw?.trim()) return undefined;
  const items = raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length > 0 ? items : undefined;
}

async function handleLinesSendTask(
  values: ScopedArgValues,
  positionals: string[],
  global: CliGlobalOptions,
  io: CliIo,
  options: ManageCommandOptions,
): Promise<number> {
  const taskId = requirePositional(positionals, 1, 'lilka lines send-task <taskId> --target <stationId|name> --instruction <text>');
  const targetStepId = asString(values.target)?.trim();
  const instruction = asString(values.instruction)?.trim();
  if (!targetStepId) {
    throw new CliConfigError('Missing required --target <stationId|name> option.', 'MISSING_ARGUMENT');
  }
  if (!instruction) {
    throw new CliConfigError('Missing required --instruction <text> option.', 'MISSING_ARGUMENT');
  }

  const resolved = await tryWithDaemonOrLocal(buildDaemonOptions(global, io, options), {
    local: async (runtime) => {
      const updated = await runtime.app.get(ResolveHumanGateUseCase, { strict: false }).execute({
        taskId,
        targetStepId,
        instruction,
        observations: asString(values.observations),
        artifacts: parseArtifactsFlag(asString(values.artifacts)),
        verification: asString(values.verification),
        walkthrough: asString(values.walkthrough),
        label: asString(values.label),
        reviewerName: asString(values.reviewer),
      });
      return serializeTaskSummary(updated);
    },
  });

  if (isJsonOutput(global)) {
    writeJson(io, { resolved: true, task: resolved });
  } else {
    io.stdoutWrite(`Human gate resolved for task ${resolved.id} -> ${targetStepId} (status: ${resolved.status}).\n`);
  }
  return CLI_EXIT_CODES.completed;
}

const LINE_ACTION_HANDLERS: Readonly<Record<string, LineActionHandler>> = {
  list: (values, _p, global, io, options) => handleLinesList(values, global, io, options),
  show: (_v, positionals, global, io, options) => handleLinesShow(positionals, global, io, options),
  tasks: handleLinesTasks,
  logs: handleLinesLogs,
  review: handleLinesReview,
  'send-task': handleLinesSendTask,
};

export async function handleLines(subArgs: string[], global: CliGlobalOptions, io: CliIo, options: ManageCommandOptions): Promise<number> {
  const { values, positionals } = parseScopedArgs(subArgs, {
    project: { type: 'string' },
    status: { type: 'string' },
    limit: { type: 'string' },
    target: { type: 'string' },
    instruction: { type: 'string' },
    observations: { type: 'string' },
    artifacts: { type: 'string' },
    verification: { type: 'string' },
    walkthrough: { type: 'string' },
    label: { type: 'string' },
    reviewer: { type: 'string' },
  });
  const action = (positionals[0] ?? 'list').toLowerCase();
  const handler = LINE_ACTION_HANDLERS[action];
  if (!handler) {
    throw new CliConfigError(`Unknown lines action "${action}". Expected one of: list, show, tasks, logs, review, send-task.`, 'UNKNOWN_SUBCOMMAND');
  }
  return handler(values, positionals, global, io, options);
}
