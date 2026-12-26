import { mkdir, realpath, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { ExecutionTraceService, type FullExecutionExport } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { createCliRunFormatter } from '../output/formatters';
import { bootstrapCliProviderAndModel, type ResolvedCliProviderModel } from '../services/cli-provider-bootstrap.service';
import { type CliCanonicalTraceReport, type CliChildTraceSummary, type CliCommandContext, CliConfigError, type CliRunOptions } from '../types';
import { buildSelfAuthoringSummary, type DotAgentsSnapshotDiff, diffDotAgentsSnapshots, snapshotDotAgents } from '../utils/dotagents-snapshot';
import { executeChatRun, executeLineRun, type RunExecutionResult } from './run/executors';
import { resolveRunPrompt } from './run/prompt';
import { buildChildTraceSummaries, buildRunTraceSummary, collectChildExecutionExports } from './run/trace';
import { mountSkillsDirectoryIntoWorkspace, resolveOrCreateRunProject } from './run/workspace';

async function resolveCanonicalRunCwd(rawCwd: string): Promise<string> {
  try {
    return await realpath(rawCwd);
  } catch {
    throw new CliConfigError(`Workspace directory does not exist: ${rawCwd}`, 'INVALID_CWD');
  }
}

function requiresModelForRun(options: CliRunOptions): boolean {
  return [options.provider, options.baseUrl, options.apiKey, options.apiKeyEnv].some(Boolean);
}

function extractReportProviderName(providerResult: ResolvedCliProviderModel | null): string | null {
  return providerResult ? providerResult.provider.name : null;
}

function extractReportModelName(providerResult: ResolvedCliProviderModel | null, requestedModel?: string): string | null {
  if (providerResult?.model) return providerResult.model.name;
  return requestedModel ?? null;
}

function extractExportedTraceParts(exported: FullExecutionExport | null): {
  execution: unknown;
  modelCalls: unknown[];
  events: FullExecutionExport['events'];
} {
  if (!exported) return { execution: null, modelCalls: [], events: [] };
  return { execution: exported.execution, modelCalls: exported.modelCalls, events: exported.events };
}

function optionalChildTracesField(childTraces: CliChildTraceSummary[]): { childTraces?: CliChildTraceSummary[] } {
  return childTraces.length > 0 ? { childTraces } : {};
}

function buildCanonicalTraceReport(params: {
  result: RunExecutionResult;
  startedAt: string;
  startedAtMs: number;
  providerResult: ResolvedCliProviderModel | null;
  options: CliRunOptions;
  canonicalCwd: string;
  projectId: string;
  dotAgentsDiff: DotAgentsSnapshotDiff;
  exported: FullExecutionExport | null;
  childExports: FullExecutionExport[];
}): CliCanonicalTraceReport {
  const completedAtMs = Date.now();
  const durationMs = Math.max(0, completedAtMs - params.startedAtMs);
  const { execution, modelCalls, events } = extractExportedTraceParts(params.exported);
  const childTraces = buildChildTraceSummaries(params.childExports);

  return {
    schemaVersion: 1,
    kind: params.result.kind,
    status: params.result.status,
    exitCode: params.result.exitCode,
    startedAt: params.startedAt,
    completedAt: new Date(completedAtMs).toISOString(),
    durationMs,
    provider: extractReportProviderName(params.providerResult),
    model: extractReportModelName(params.providerResult, params.options.model),
    cwd: params.canonicalCwd,
    projectId: params.projectId,
    agentId: params.result.agentId,
    conversationId: params.result.conversationId,
    taskId: params.result.taskId,
    traceId: params.result.traceId,
    finalText: params.result.finalText,
    error: params.result.runError,
    summary: buildRunTraceSummary(params.exported, durationMs, params.childExports),
    selfAuthoring: buildSelfAuthoringSummary(params.dotAgentsDiff, events, childTraces),
    execution,
    modelCalls,
    events,
    ...optionalChildTracesField(childTraces),
  };
}

async function writeTraceOutIfConfigured(traceOut: string | undefined, report: CliCanonicalTraceReport): Promise<void> {
  if (!traceOut) return;
  await mkdir(dirname(traceOut), { recursive: true });
  await writeFile(traceOut, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
}

async function exportRunTrace(app: CliCommandContext['runtime']['app'], traceId: string | null): Promise<FullExecutionExport | null> {
  if (!traceId) return null;
  const traceService = app.get(ExecutionTraceService, { strict: false });
  return traceService.exportFullExecution(traceId).catch(() => null);
}

export async function executeRunCommand(options: CliRunOptions, context: CliCommandContext): Promise<number> {
  const app = context.runtime.app;
  const prompt = await resolveRunPrompt(options, context);
  const canonicalCwd = await resolveCanonicalRunCwd(options.cwd);
  const mountedSkills = options.skillsDir ? await mountSkillsDirectoryIntoWorkspace(options.skillsDir, canonicalCwd) : [];
  const project = await resolveOrCreateRunProject(app, canonicalCwd);
  const providerResult = await bootstrapCliProviderAndModel(app, options, {
    env: context.io.env,
    requireModel: requiresModelForRun(options),
  });

  const beforeSnapshot = await snapshotDotAgents(canonicalCwd);
  const formatter = createCliRunFormatter(options.output, context.io, { quiet: options.quiet });
  const startedAtMs = Date.now();
  const startedAt = new Date(startedAtMs).toISOString();

  const result = options.line
    ? await executeLineRun(app, project, providerResult, mountedSkills, prompt, canonicalCwd, startedAt, options, context, formatter)
    : await executeChatRun(app, project, providerResult, mountedSkills, prompt, canonicalCwd, startedAt, options, context, formatter);

  await context.runtime.flushHooks();
  const dotAgentsDiff = diffDotAgentsSnapshots(beforeSnapshot, await snapshotDotAgents(canonicalCwd));
  const exported = await exportRunTrace(app, result.traceId);
  const childExports = await collectChildExecutionExports(app, {
    projectId: project.id,
    parentTraceId: result.traceId,
    startedAtMs,
  });

  const report = buildCanonicalTraceReport({
    result,
    startedAt,
    startedAtMs,
    providerResult,
    options,
    canonicalCwd,
    projectId: project.id,
    dotAgentsDiff,
    exported,
    childExports,
  });

  await writeTraceOutIfConfigured(options.traceOut, report);
  formatter.onComplete(report, options.traceOut);
  return result.exitCode;
}
