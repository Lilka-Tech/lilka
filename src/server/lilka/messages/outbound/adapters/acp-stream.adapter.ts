import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import type { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { resolveAgentCapabilityMode, resolveAgentToolUseMode } from '@/server/lilka/agents/domain/services/agent-capability-mode.policy';
import { assertEvalSandboxToolCallAllowed } from '@/server/lilka/evals/domain/services/eval-sandbox-policy.helper';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { EMPTY_TOOL_AFTER_PLAN } from '@/server/lilka/hooks/application/runtime/tool-after-plan';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain';
import { CurationTaskToolPolicyService } from '@/server/lilka/memories/domain/services/curation-task-tool-policy.service';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { createBoundedAcpReader } from '@/server/lilka/messages/domain/services/acp-bounded-reader';
import {
  mapCursorAskQuestionParams,
  mapElicitationCreateParams,
  toCursorAskQuestionResponse,
  toElicitationCreateResponse,
} from '@/server/lilka/messages/domain/services/acp-user-prompt-conversion';
import { GenerationRunHookDiagnosticsService } from '@/server/lilka/messages/domain/services/generation-run-hook-diagnostics.service';
import { ContextCheckpointService } from '@/server/lilka/messages/journal/application/services/context-checkpoint.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import type { SkillWithFiles } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import type { CustomToolResolution, ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { ISOLATED_KIRO_AGENT_NAME, isolatedAcpExecutableFingerprint } from '@/server/shared/helpers/acp-executable-identity.helper';
import { journalTranscriptReferenceFromParts } from '@/server/shared/helpers/journal-transcript-reference';
import { resolveWorkspaceTempDirectory } from '@/server/shared/helpers/lilka-data-directory';
import { yieldToEventLoop } from '@/server/shared/helpers/yield-event-loop.helper';
import type { ResolvedToolAfterPlan } from '@/server/shared/hooks/tool-after-plan';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { CODEX_COMPACTION_PROMPT } from '@/server/shared/prompts/codex-compaction.prompt';
import { WorkspaceCommandSafetyService } from '@/server/shared/services/workspace-command-safety.service';
import type { AcpUserPrompt, AcpUserPromptResponse } from '@/server/shared/types/acp-user-prompt.type';
import type { StationHarness } from '@/server/shared/types/agency.type';
import type {
  AssistantGenerationResult,
  DomainLanguageModelUsage,
  DomainToolSet,
  EvalSandboxPolicy,
  MessageStreamChunk,
  StoredStreamPart,
} from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { AdvisorExecutorContract } from '../../domain/contracts/advisor-executor.contract';
import { SubagentMessageDispatcherContract } from '../../domain/contracts/subagent-message-dispatcher.contract';
import { ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import { UserSettingsContract } from '../../domain/contracts/user-settings.contract';
import type { MessageEntity } from '../../domain/entities/message.entity';
import { AcpTeamCoordinatorService } from '../../domain/services/acp-team-coordinator.service';
import { AcpUserPromptCoordinator } from '../../domain/services/acp-user-prompt-coordinator.service';
import { admissionJournalFor } from '../../domain/services/admission-journal';
import { AgentCapabilityResolverService } from '../../domain/services/agent-capability-resolver.service';
import { buildDirectSkillInstructionBlocks } from '../../domain/services/capability-context';
import { decodeCompressionHookResult, decodeCompressionHookSelection } from '../../domain/services/compression-hook-selection';
import { contextCompactionThreshold, resolveEffectiveContextWindow } from '../../domain/services/context-window-policy';
import { CrossHarnessDelegationService } from '../../domain/services/cross-harness-delegation.service';
import { InferencePhaseAdmission } from '../../domain/services/execution-admission';
import { HookContentStore } from '../../domain/services/hook-content-store';
import {
  type InstructionBlock,
  knowledgeInstructionBlock,
  lilkaExecutionInstructionBlock,
  memoryInstructionBlocks,
  projectInstructionsInstructionBlock,
  snapshotInstructionBlocks,
  taskMissionInstructionBlock,
} from '../../domain/services/instruction-context';
import type { JournalTranscriptRetention } from '../../domain/services/journal-transcript-retention';
import { formatAssistantHistoryContent, formatAssistantHistoryReasoning } from '../../domain/services/message-history-context.service';
import { PersistedSubagentService } from '../../domain/services/persisted-subagent.service';
import { stationCapabilities, stationPermissions } from '../../domain/services/station-harness';
import { StreamIdlePauseTracker } from '../../domain/services/stream-idle-pause-tracker.service';
import { isEphemeralStreamPartType } from '../../domain/services/stream-part-coalescence';
import type { StructuredPublicationDefinition } from '../../domain/services/structured-publication-session';
import { AcpCooperativeCancel } from './acp-cooperative-cancel';
import { AcpDiagnosticBuffer } from './acp-diagnostic-buffer';
import type { AcpIncomingRequestContext, AcpLiveConnection, AcpTerminalHandle, JsonRpcMessageType } from './acp-live-connection.type';
import { AcpMcpObservabilityBridge } from './acp-mcp-observability-bridge';
import { AcpNativeDelegation } from './acp-native-delegation';
import { AcpOrchestrationBridge, type AcpOrchestrationSession } from './acp-orchestration-bridge';
import { AcpProcessManager } from './acp-process-manager.adapter';
import { AcpPromptCursor } from './acp-prompt-cursor';
import { AcpMapperRetention, AcpSessionUpdateMapper, type AcpUsageCost, extractAcpUsageCost } from './acp-session-update.mapper';
import { acpSetupBudget } from './acp-setup-budget';
import { AcpStructuredPublicationBridge } from './acp-structured-publication.bridge';
import { AcpToolInputTracker } from './acp-tool-input-tracker';
import { AcpWorkspaceBridge } from './acp-workspace-bridge';

/** Native terminal waits must never suspend a run forever. */
function terminalWaitTimeoutMs(): number {
  const configured = Number(process.env.LILKA_ACP_TERMINAL_WAIT_TIMEOUT_MS);
  return Number.isFinite(configured) && configured > 0 ? configured : 300_000;
}

type JsonRpcRequest = {
  jsonrpc: '2.0';
  id: number;
  method: string;
  params?: Record<string, unknown>;
};

type JsonRpcMessage = JsonRpcMessageType;

const ACP_ESTIMATED_CHARACTERS_PER_TOKEN = 2.4;

export type {
  AcpClientCapabilities,
  AcpConfigOption,
  AcpConfigOptionValue,
  AcpDiscoveryResult,
  AcpSessionMode,
  AcpSessionModeState,
} from './acp-types';

import type { AcpClientCapabilities, AcpConfigOption, AcpConfigOptionValue, AcpDiscoveryResult, AcpSessionModeState } from './acp-types';

export type AcpPermittedMcp = {
  name: string;
  transport: McpTransport;
  command?: string | null;
  args?: string[] | null;
  url?: string | null;
  envData?: Record<string, string> | null;
};

type AcpMcpServerConfig =
  | {
      type: 'http';
      name: string;
      url: string;
      headers: { name: string; value: string }[];
    }
  | {
      type: 'sse';
      name: string;
      url: string;
      headers: { name: string; value: string }[];
    }
  | {
      type: 'stdio';
      name: string;
      command: string;
      args: string[];
      env: { name: string; value: string }[];
    };

type AcpTerminalExitStatus = { exitCode: number | null; signal: string | null };

type SandboxedCommand = { command: string; args: string[] };

const TERMINAL_METHODS = new Set(['terminal/create', 'terminal/output', 'terminal/wait_for_exit', 'terminal/kill', 'terminal/release']);
const ACP_DISCOVERY_TIMEOUT_MS = 45_000;

const sessionModelByConnection = new WeakMap<AcpLiveConnection, string>();
const overrideModelByConnection = new WeakMap<AcpLiveConnection, string>();
const previousSessionCostUsdByConnection = new WeakMap<AcpLiveConnection, number>();

export type ExtractedAcpPromptUsage = {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cachedInputTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
  costUsd?: number;
};

const ACP_USAGE_TERMINAL_BUDGET_BYTES = 800;
const OPTIONAL_ACP_PROVENANCE_KEYS = ['acpSessionId', 'acpModel', 'acpRegistryId', 'acpProviderId', 'acpProviderName'] as const;

function nonNegativeNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function firstNonNegativeNumber(record: Record<string, unknown> | null, keys: readonly string[]): number | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const num = nonNegativeNumber(record[key]);
    if (num !== undefined) return num;
  }
  return undefined;
}

function sumOptionalCounts(a?: number, b?: number): number | undefined {
  if (a === undefined && b === undefined) return undefined;
  return (a ?? 0) + (b ?? 0);
}

function stripAsciiControlChars(value: string): string {
  let cleaned = '';
  for (const ch of value) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp >= 0x20 && cp !== 0x7f) cleaned += ch;
  }
  return cleaned;
}

function jsonStringPayloadBytes(value: string): number {
  return Buffer.byteLength(JSON.stringify(value), 'utf8') - 2;
}

function truncateToJsonByteBudget(value: string, maxBytes: number): string | undefined {
  let bounded = '';
  for (const cp of Array.from(value)) {
    const next = bounded + cp;
    if (jsonStringPayloadBytes(next) > maxBytes) break;
    bounded = next;
  }
  return bounded || undefined;
}

function boundCompactString(value: unknown, maxBytes: number): string | undefined {
  if (typeof value !== 'string' || maxBytes <= 0) return undefined;
  const cleaned = stripAsciiControlChars(value).trim();
  if (!cleaned) return undefined;
  return jsonStringPayloadBytes(cleaned) <= maxBytes ? cleaned : truncateToJsonByteBudget(cleaned, maxBytes);
}

function roundUsd(amount: number): number {
  return Math.round(amount * 1e9) / 1e9;
}

function asPlainObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function compactExtractedPromptUsage(raw: ExtractedAcpPromptUsage): ExtractedAcpPromptUsage | null {
  const result: ExtractedAcpPromptUsage = {};
  let hasAny = false;
  for (const [key, value] of Object.entries(raw) as Array<[keyof ExtractedAcpPromptUsage, number | undefined]>) {
    if (value !== undefined) {
      result[key] = value;
      hasAny = true;
    }
  }
  return hasAny ? result : null;
}

function resolvePromptTotalTokens(rawUsage: Record<string, unknown> | null, inputTokens?: number, outputTokens?: number): number | undefined {
  const explicit = firstNonNegativeNumber(rawUsage, ['totalTokens', 'total_tokens']);
  if (explicit !== undefined) return explicit;
  return inputTokens !== undefined && outputTokens !== undefined ? inputTokens + outputTokens : undefined;
}

function extractPromptUsdCost(record: Record<string, unknown>, rawUsage: Record<string, unknown> | null): number | undefined {
  const cost = extractAcpUsageCost(record) ?? (rawUsage ? extractAcpUsageCost(rawUsage) : null);
  return cost && cost.currency === 'USD' ? cost.amount : undefined;
}

/**
 * Extracts per-turn token usage and direct USD cost from an ACP `session/prompt` JSON-RPC result.
 * Supports both camelCase and snake_case field conventions across ACP agent implementations.
 */
export function extractAcpPromptUsage(result: unknown): ExtractedAcpPromptUsage | null {
  const record = asPlainObject(result);
  if (!record) return null;
  const rawUsage = asPlainObject(record.usage);

  const inputTokens = firstNonNegativeNumber(rawUsage, ['inputTokens', 'input_tokens']);
  const outputTokens = firstNonNegativeNumber(rawUsage, ['outputTokens', 'output_tokens']);

  return compactExtractedPromptUsage({
    inputTokens,
    outputTokens,
    totalTokens: resolvePromptTotalTokens(rawUsage, inputTokens, outputTokens),
    cachedInputTokens: firstNonNegativeNumber(rawUsage, ['cachedReadTokens', 'cached_read_tokens', 'cachedInputTokens', 'cached_input_tokens']),
    cacheWriteTokens: firstNonNegativeNumber(rawUsage, ['cachedWriteTokens', 'cached_write_tokens', 'cacheWriteTokens', 'cache_write_tokens']),
    reasoningTokens: firstNonNegativeNumber(rawUsage, ['thoughtTokens', 'thought_tokens', 'reasoningTokens', 'reasoning_tokens']),
    costUsd: extractPromptUsdCost(record, rawUsage),
  });
}

function mergeExtractedAcpPromptUsage(base: ExtractedAcpPromptUsage | null, next: ExtractedAcpPromptUsage | null): ExtractedAcpPromptUsage | null {
  if (!base) return next;
  if (!next) return base;
  const costUsd = sumOptionalCounts(base.costUsd, next.costUsd);
  return compactExtractedPromptUsage({
    inputTokens: sumOptionalCounts(base.inputTokens, next.inputTokens),
    outputTokens: sumOptionalCounts(base.outputTokens, next.outputTokens),
    totalTokens: sumOptionalCounts(base.totalTokens, next.totalTokens),
    cachedInputTokens: sumOptionalCounts(base.cachedInputTokens, next.cachedInputTokens),
    cacheWriteTokens: sumOptionalCounts(base.cacheWriteTokens, next.cacheWriteTokens),
    reasoningTokens: sumOptionalCounts(base.reasoningTokens, next.reasoningTokens),
    costUsd: costUsd !== undefined ? roundUsd(costUsd) : undefined,
  });
}

function resolveActiveAcpModel(agent: AgentEntity, connection: AcpLiveConnection): string | undefined {
  const override = overrideModelByConnection.get(connection);
  if (override) return override;
  const configured = agent.acpOptions?.model;
  if (typeof configured === 'string' && configured.trim()) return configured.trim();
  const modelOption = connection.discovery?.configOptions?.find(
    (option) => (option.category ?? '').trim().toLowerCase() === 'model' || option.id.trim().toLowerCase() === 'model',
  );
  if (typeof modelOption?.currentValue === 'string' && modelOption.currentValue.trim()) return modelOption.currentValue.trim();
  return sessionModelByConnection.get(connection);
}

function hasExactPromptTokens(usage: ExtractedAcpPromptUsage | null): usage is ExtractedAcpPromptUsage {
  if (!usage) return false;
  return (usage.inputTokens ?? 0) > 0 || (usage.outputTokens ?? 0) > 0 || (usage.totalTokens ?? 0) > 0;
}

function buildExactTokenMetrics(usage: ExtractedAcpPromptUsage): Partial<DomainLanguageModelUsage> {
  const fields: Partial<DomainLanguageModelUsage> = { tokenAccuracy: 'exact' };
  const keys = ['inputTokens', 'outputTokens', 'totalTokens', 'cachedInputTokens', 'cacheWriteTokens', 'reasoningTokens'] as const;
  for (const key of keys) {
    if (usage[key] !== undefined) fields[key] = usage[key];
  }
  return fields;
}

function buildAcpTokenMetrics(
  promptResultUsage: ExtractedAcpPromptUsage | null,
  totalPromptChars: number,
  accumulatedTextLength: number,
  observedOutputActivity: boolean,
): Partial<DomainLanguageModelUsage> {
  if (hasExactPromptTokens(promptResultUsage)) {
    return buildExactTokenMetrics(promptResultUsage);
  }
  if (!observedOutputActivity || (totalPromptChars <= 0 && accumulatedTextLength <= 0)) {
    return {};
  }
  const inputTokens = Math.max(1, Math.ceil(totalPromptChars / 4));
  const outputTokens = Math.ceil(accumulatedTextLength / 4);
  return { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens, tokenAccuracy: 'estimated' };
}

function buildAcpContextWindowFields(
  latestContextUsage: { usedTokens: number; contextWindow: number; effectiveContextWindow?: number } | null,
): Partial<DomainLanguageModelUsage> {
  if (!latestContextUsage) return {};
  // ACP usage_update.used is context occupancy, not per-call consumption.
  return {
    contextWindow: latestContextUsage.contextWindow,
    effectiveContextWindow: latestContextUsage.effectiveContextWindow ?? latestContextUsage.contextWindow,
  };
}

function resolveAcpProviderId(agent: AgentEntity, engine: { kind: 'acp' | 'model'; id: string } | undefined): string | undefined {
  if (agent.acpProvider?.id) return boundCompactString(agent.acpProvider.id, 48);
  return engine?.kind === 'acp' ? boundCompactString(engine.id, 48) : undefined;
}

function resolveAcpProviderName(agent: AgentEntity, acpCommand: string | null | undefined): string {
  const candidate = agent.acpProvider?.name ?? acpCommand ?? agent.acpCommand ?? 'ACP';
  return boundCompactString(candidate, 64) ?? 'ACP';
}

function buildAcpProvenanceFields(
  agent: AgentEntity,
  acpCommand: string | null | undefined,
  engine: { kind: 'acp' | 'model'; id: string } | undefined,
  connection: AcpLiveConnection,
): Partial<DomainLanguageModelUsage> {
  const fields: Partial<DomainLanguageModelUsage> = {
    acpProviderName: resolveAcpProviderName(agent, acpCommand),
  };
  const optionalPairs: Array<[(typeof OPTIONAL_ACP_PROVENANCE_KEYS)[number], string | undefined]> = [
    ['acpProviderId', resolveAcpProviderId(agent, engine)],
    ['acpRegistryId', boundCompactString(agent.acpProvider?.registryId, 48)],
    ['acpModel', boundCompactString(resolveActiveAcpModel(agent, connection), 96)],
    ['acpSessionId', boundCompactString(connection.sessionId, 96)],
  ];
  for (const [key, value] of optionalPairs) {
    if (value) fields[key] = value;
  }
  return fields;
}

function serializedTerminalUsageBytes(usage: DomainLanguageModelUsage): number {
  return Buffer.byteLength(JSON.stringify({ finishReason: 'stop', usage }), 'utf8');
}

function omitUsageProperty(usage: DomainLanguageModelUsage, key: (typeof OPTIONAL_ACP_PROVENANCE_KEYS)[number]): DomainLanguageModelUsage {
  const entries = Object.entries(usage).filter(([entryKey]) => entryKey !== key);
  return Object.fromEntries(entries) as DomainLanguageModelUsage;
}

function enforceAcpUsageBudget(usage: DomainLanguageModelUsage): DomainLanguageModelUsage {
  if (serializedTerminalUsageBytes(usage) <= ACP_USAGE_TERMINAL_BUDGET_BYTES) return usage;
  let trimmed = usage;
  for (const key of OPTIONAL_ACP_PROVENANCE_KEYS) {
    trimmed = omitUsageProperty(trimmed, key);
    if (serializedTerminalUsageBytes(trimmed) <= ACP_USAGE_TERMINAL_BUDGET_BYTES) return trimmed;
  }
  return trimmed;
}

function buildAcpGenerationUsage(input: {
  agent: AgentEntity;
  acpCommand?: string | null;
  engine?: { kind: 'acp' | 'model'; id: string };
  connection: AcpLiveConnection;
  promptResultUsage: ExtractedAcpPromptUsage | null;
  latestSessionUsageCostUsd?: number;
  latestContextUsage: { usedTokens: number; contextWindow: number; effectiveContextWindow?: number } | null;
  totalPromptChars: number;
  accumulatedTextLength: number;
  observedOutputActivity: boolean;
}): DomainLanguageModelUsage | undefined {
  const {
    agent,
    acpCommand,
    engine,
    connection,
    promptResultUsage,
    latestSessionUsageCostUsd,
    latestContextUsage,
    totalPromptChars,
    accumulatedTextLength,
    observedOutputActivity,
  } = input;
  if (promptResultUsage === null && latestContextUsage === null && accumulatedTextLength <= 0 && totalPromptChars <= 0) {
    return undefined;
  }

  const resolvedCostUsd = promptResultUsage?.costUsd ?? latestSessionUsageCostUsd;
  const usage: DomainLanguageModelUsage = {
    ...buildAcpTokenMetrics(promptResultUsage, totalPromptChars, accumulatedTextLength, observedOutputActivity),
    ...(resolvedCostUsd !== undefined ? { costUsd: resolvedCostUsd } : {}),
    costStatus: resolvedCostUsd !== undefined ? 'calculated' : 'unavailable',
    ...buildAcpContextWindowFields(latestContextUsage),
    ...buildAcpProvenanceFields(agent, acpCommand, engine, connection),
  };

  return enforceAcpUsageBudget(usage);
}

function isEvalSandboxEnv(): boolean {
  return process.env.DOTAGENTS_EVAL_SANDBOX === '1';
}

function injectEvalSandboxEnv(rawEnv?: string | null): string {
  let base: Record<string, string | number | boolean | null> = {};
  if (rawEnv?.trim()) {
    try {
      const parsed = JSON.parse(rawEnv);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) base = { ...(parsed as Record<string, string | number | boolean | null>) };
    } catch {
      base = {};
    }
  }
  return JSON.stringify({ ...base, DOTAGENTS_EVAL_SANDBOX: '1', LILKA_INTERNAL: '1', DOTAGENTS_INTERNAL: '1' });
}

function escapeSandboxLiteral(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
}

function requireTerminalCommand(value: unknown): string {
  if (typeof value !== 'string') throw new Error('terminal/create requires a "command" string');
  return value;
}

function requireWorkspaceCwd(value: string | undefined): string {
  if (!value) throw new Error('terminal/create requires a workspace cwd');
  return value;
}

function stringArguments(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function environmentEntries(value: unknown): Array<{ name?: unknown; value?: unknown }> {
  return Array.isArray(value) ? value : [];
}

function numericLimit(value: unknown): number {
  return typeof value === 'number' ? value : Number.POSITIVE_INFINITY;
}

/**
 * Native ACP terminals must inherit a filesystem policy, not only a validated
 * initial cwd. Otherwise `cd ..` or an absolute path escapes the project after
 * the process starts.
 */
export function createSandboxedTerminalCommand(command: string, args: string[], workspaceCwd: string, sandboxTmp?: string): SandboxedCommand {
  const workspaceRoot = realpathSync(resolve(workspaceCwd));
  if (process.platform === 'darwin') {
    const quotedRoot = escapeSandboxLiteral(workspaceRoot);
    const quotedHome = escapeSandboxLiteral(realpathSync(homedir()));
    const quotedTmp = sandboxTmp ? escapeSandboxLiteral(realpathSync(resolve(sandboxTmp))) : null;
    const allowTmpClause = quotedTmp ? ` (require-not (subpath "${quotedTmp}"))` : '';
    const deniedGitPaths = resolveGitMetadataPaths(workspaceRoot).map((path) => `(deny file-write* (subpath "${escapeSandboxLiteral(path)}"))`);
    const profile = [
      '(version 1)',
      '(allow default)',
      `(deny file-read-data (require-all (subpath "${quotedHome}") (require-not (subpath "${quotedRoot}"))${allowTmpClause} (require-not (subpath "${quotedHome}/.nvm")) (require-not (subpath "${quotedHome}/.bun")) (require-not (subpath "${quotedHome}/.local/bin")) (require-not (subpath "${quotedHome}/Library")) (require-not (literal "${quotedHome}/.CFUserTextEncoding"))))`,
      `(deny file-read-data (require-all (subpath "/private/tmp") (require-not (subpath "${quotedRoot}"))${allowTmpClause}))`,
      `(deny file-read-data (require-all (subpath "/private/var/folders") (require-not (subpath "${quotedRoot}"))${allowTmpClause}))`,
      `(deny file-read-data (require-all (subpath "/Volumes") (require-not (subpath "${quotedRoot}"))${allowTmpClause}))`,
      quotedTmp
        ? `(deny file-write* (require-all (require-not (subpath "${quotedRoot}")) (require-not (subpath "${quotedTmp}"))))`
        : `(deny file-write* (require-not (subpath "${quotedRoot}")))`,
      ...deniedGitPaths,
    ].join(' ');
    return {
      command: '/usr/bin/sandbox-exec',
      args: ['-p', profile, command, ...args],
    };
  }
  throw new Error(`ACP native terminal sandbox is unavailable on ${process.platform}; terminal execution was blocked.`);
}

function resolveGitMetadataPaths(workspaceRoot: string): string[] {
  const dotGit = resolve(workspaceRoot, '.git');
  try {
    if (statSync(dotGit).isDirectory()) return [realpathSync(dotGit)];
    const pointer = readFileSync(dotGit, 'utf8').match(/^gitdir:\s*(.+)\s*$/i)?.[1];
    if (!pointer) return [dotGit];
    const gitDir = realpathSync(resolve(workspaceRoot, pointer));
    try {
      const commonPointer = readFileSync(resolve(gitDir, 'commondir'), 'utf8').trim();
      return [dotGit, gitDir, realpathSync(resolve(gitDir, commonPointer))];
    } catch {
      return [dotGit, gitDir];
    }
  } catch {
    return [dotGit];
  }
}

export type OpenAcpConnectionParams = {
  stationHarness?: StationHarness;
  readinessProbe?: boolean;
  structuredPublication?: StructuredPublicationDefinition;
  isolatedEvaluation?: boolean;
  evalSandbox?: EvalSandboxPolicy;
  nativePermissionPolicy?: 'deny';
  userPrompt?: string;
  taskId?: string;
  agent: AgentEntity;
  workspaceCwd?: string;
  projectId?: string;
  conversationId?: string;
  toolAfterPlan?: ResolvedToolAfterPlan;
  abortSignal?: AbortSignal;
  skills?: SkillWithFiles[];
  permittedMcps?: AcpPermittedMcp[];
  orchestration?: AcpOrchestrationSession;
  acpCommand?: string | null;
  acpArgs?: string | null;
  acpEnv?: string | null;
  generationRunId?: UUID;
  subagentExecutionContext?: import('../../domain/contracts/subagent-executor.contract').SubagentExecutionContext;
};

type AcpStreamParams = {
  stationHarness?: StationHarness;
  transcriptRetention?: JournalTranscriptRetention;
  resolveJournalTranscript?: () => Promise<StoredStreamPart[]>;
  admissionTeamId?: string;
  readinessProbe?: boolean;
  structuredPublication?: StructuredPublicationDefinition;
  isolatedEvaluation?: boolean;
  evalSandbox?: EvalSandboxPolicy;
  memoryPrincipal?: string | null;
  nativePermissionPolicy?: 'deny';
  agent: AgentEntity;
  history: MessageEntity[];
  userPrompt: string;
  images?: Array<{ data: string; mimeType: string }>;
  workspaceCwd?: string;
  projectId?: string;
  abortSignal?: AbortSignal;
  skills?: SkillWithFiles[];
  suppliedSkillIds?: readonly string[];
  permittedMcps?: AcpPermittedMcp[];
  agencyContext?: string;
  memoryContext?: MemoryContextBundle;
  knowledgeContext?: string;
  taskMissionContext?: string;
  conversationContext?: string;
  sessionContext?: string;
  orchestration?: AcpOrchestrationSession;
  acpCommand?: string | null;
  acpArgs?: string | null;
  acpEnv?: string | null;
  connection?: AcpLiveConnection;
  keepAlive?: boolean;
  contextWindowCapTokens?: number | null;
  conversationId?: string;
  taskId?: string;
  stepId?: string | null;
  generationRunId?: UUID;
  traceId?: string;
  modelCallId?: string;
  engine?: { kind: 'acp' | 'model'; id: string };
  onContextReady?: (context: Record<string, unknown>) => Promise<void> | void;
  subagentExecutionContext?: import('../../domain/contracts/subagent-executor.contract').SubagentExecutionContext;
};

@Injectable()
export class AcpStreamAdapter {
  constructor(
    private readonly processManager: AcpProcessManager,
    private readonly fileValidator: FileValidationService,
    private readonly workspaceDispatcher: WorkspaceToolDispatcher,
    private readonly toolRegistry: ToolRegistryContract,
    private readonly workspaceCommandSafety: WorkspaceCommandSafetyService,
    private readonly acpUserPromptCoordinator: AcpUserPromptCoordinator,
    private readonly streamIdlePauseTracker: StreamIdlePauseTracker,
    @InjectPinoLogger(AcpStreamAdapter.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly moduleRef?: ModuleRef,
    @Optional() private readonly contextCheckpoints?: ContextCheckpointService,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
    @Optional() private readonly customToolRuntime?: CustomToolRuntimeService,
    private readonly curationPolicy?: CurationTaskToolPolicyService,
    @Optional() private readonly agentCapabilityResolver?: AgentCapabilityResolverService,
    @Optional() private readonly hookConfigurations?: HookConfigurationRepository,
    @Optional() private readonly toolSetBuilder?: ToolSetBuilderContract,
  ) {}

  async *generateStream(params: AcpStreamParams): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    return yield* this.generateAttempt(params);
  }

  private async *generateAttempt(
    inputParams: AcpStreamParams,
    onPromptSent?: () => void,
  ): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    const params: AcpStreamParams = inputParams.isolatedEvaluation
      ? {
          ...inputParams,
          history: [],
          images: undefined,
          projectId: undefined,
          conversationId: undefined,
          memoryPrincipal: null,
          taskId: undefined,
          stepId: undefined,
          generationRunId: undefined,
          skills: [],
          permittedMcps: [],
          agencyContext: '',
          memoryContext: {},
          knowledgeContext: '',
          taskMissionContext: '',
          conversationContext: '',
          sessionContext: '',
          orchestration: undefined,
          connection: undefined,
          keepAlive: false,
          agent: { ...inputParams.agent, toolCallPermissions: [] },
        }
      : inputParams;
    const {
      agent,
      history,
      userPrompt,
      abortSignal,
      skills: suppliedSkills = [],
      agencyContext = '',
      memoryContext = {},
      knowledgeContext = '',
      taskMissionContext = '',
      conversationContext = '',
      sessionContext = '',
      orchestration,
      connection: suppliedConnection,
      keepAlive: requestedKeepAlive = false,
    } = params;
    if (params.taskId && !this.curationPolicy) throw new Error('ACP task tool authorization unavailable');
    if (params.isolatedEvaluation && !params.structuredPublication) throw new Error('Isolated ACP requires structured publication');
    const privateCuration = Boolean(await this.curationPolicy?.allowedTools(params.taskId));
    const isolated = !!params.isolatedEvaluation;
    const inEvalSandbox = Boolean(params.evalSandbox?.enabled || isEvalSandboxEnv());
    const { stationHarness } = params;
    const skills = privateCuration || isolated ? [] : stationCapabilities({ skills: suppliedSkills, toolPermissions: [] }, stationHarness).skills;
    const permittedMcps =
      privateCuration || isolated || inEvalSandbox
        ? []
        : (params.permittedMcps ?? []).filter((mcp) => !stationHarness?.mcpNames || stationHarness.mcpNames.includes(mcp.name));
    // Never inherit the prior station's context, grants or live workspace bridge.
    const ephemeral = privateCuration || isolated || inEvalSandbox || !!stationHarness;
    const existingConnection = ephemeral ? undefined : suppliedConnection;
    const keepAlive = ephemeral ? false : requestedKeepAlive;
    const nativePermissionPolicy = isolated || stationHarness?.toolNames ? 'deny' : params.nativePermissionPolicy;
    const effectiveOrchestration = inEvalSandbox ? undefined : orchestration;
    const [toolAfterPlan, activeProject] = await Promise.all([
      Promise.resolve(EMPTY_TOOL_AFTER_PLAN),
      isolated || params.readinessProbe ? Promise.resolve(null) : this.resolveActiveProject(params.projectId),
    ]);

    let connection =
      existingConnection ??
      (await this.openConnection({
        agent,
        stationHarness,
        userPrompt,
        taskId: params.taskId,
        workspaceCwd: params.workspaceCwd,
        projectId: params.projectId,
        conversationId: params.conversationId,
        toolAfterPlan,
        abortSignal,
        skills,
        permittedMcps,
        orchestration: effectiveOrchestration,
        acpCommand: params.acpCommand,
        acpArgs: params.acpArgs,
        acpEnv: params.acpEnv,
        generationRunId: params.generationRunId,
        nativePermissionPolicy,
        readinessProbe: params.readinessProbe,
        isolatedEvaluation: isolated,
        evalSandbox: params.evalSandbox,
        structuredPublication: params.structuredPublication,
        subagentExecutionContext: params.subagentExecutionContext,
      }));
    connection.requestContext.toolAfterPlan = toolAfterPlan;
    if (params.nativePermissionPolicy === 'deny') connection.requestContext.nativePermissionPolicy = 'deny';
    const bindExecutionContext = () => {
      connection.requestContext.generationRunId = params.generationRunId;
      connection.workspaceBridge?.setExecutionContext({
        generationRunId: params.generationRunId,
        taskId: params.taskId,
        memoryPrincipal: params.memoryPrincipal,
        abortSignal: params.abortSignal,
        conversationId: params.conversationId,
      });
    };
    connection.workspaceBridge?.setObjective(userPrompt);
    bindExecutionContext();

    const admission = new InferencePhaseAdmission({
      team: params.admissionTeamId ?? params.generationRunId ?? params.conversationId ?? agent.id,
      provider:
        agent.acpProvider?.id ??
        createHash('sha256')
          .update(params.acpCommand ?? agent.acpCommand ?? 'ACP')
          .digest('hex'),
      signal: abortSignal,
      journal: admissionJournalFor(this.dataSource),
    });
    const streamParts: StoredStreamPart[] = [];
    let accumulatedText = '';
    let latestUsage: {
      usedTokens: number;
      contextWindow: number;
      effectiveContextWindow?: number;
    } | null = null;
    let promptResultUsage: ExtractedAcpPromptUsage | null = null;
    let latestSessionUsageCostUsd: number | undefined;
    let totalPromptChars = 0;
    let observedOutputActivity = false;
    let currentHistory = history;
    let currentUserPrompt = userPrompt;
    let currentConversationContext = conversationContext;
    let compactionIteration = 0;
    let promptCompleted = false;
    let activeCancellation: AcpCooperativeCancel | undefined;
    const knownAcpWindow = await this.resolveKnownAcpContextWindow(agent);
    const currentInstructionBlocks = () => {
      const instructionBlocks = this.buildInstructionBlocks(
        agent,
        skills,
        agencyContext,
        memoryContext,
        currentConversationContext,
        knowledgeContext,
        sessionContext,
        taskMissionContext,
        Boolean(connection.orchestrationBridge),
        toolAfterPlan,
        (connection.workspaceBridge?.toolCount ?? 0) > 0,
        currentUserPrompt,
        params.suppliedSkillIds,
      );
      instructionBlocks.splice(
        agent.systemPrompt?.trim() ? 1 : 0,
        0,
        lilkaExecutionInstructionBlock({
          agentName: agent.name,
          project: activeProject,
          isLineWorkStation: !!orchestration,
          hasWorkspace: Boolean(params.workspaceCwd ?? connection.requestContext.workspaceCwd),
          workspacePath: params.workspaceCwd ?? connection.requestContext.workspaceCwd,
          toolNames: connection.workspaceBridge?.toolNames ?? [],
          toolMode: connection.workspaceBridge?.toolCount ? resolveAgentToolUseMode(agent.toolUseMode) : 'none',
          nativeCapabilities: [
            ...(connection.requestContext.clientCapabilities.fs?.readTextFile ? ['fs/read_text_file'] : []),
            ...(connection.requestContext.clientCapabilities.fs?.writeTextFile ? ['fs/write_text_file'] : []),
            ...(connection.requestContext.clientCapabilities.terminal ? ['terminal'] : []),
          ],
          skillNames: skills.map((skill) => skill.name),
          skillMode: skills.length ? 'progressive' : 'none',
          mcpNames: permittedMcps.length ? permittedMcps.map((mcp) => mcp.name) : connection.mcpServerNames,
          mcpMode: permittedMcps.length || connection.mcpServerNames.length ? 'progressive' : 'none',
          hasKnowledge: Boolean(knowledgeContext.trim()),
          hasUserMemory: Boolean(memoryContext.userMemory),
          hasProjectMemory: Boolean(memoryContext.projectMemory),
        }),
      );
      return instructionBlocks;
    };
    const replaceConnection = async () => {
      const sourceSessionId = connection.sessionId;
      await this.closeConnection(connection, {
        closeSession: true,
        killProcess: true,
      });
      const replacement = await this.openConnection({
        agent,
        stationHarness,
        taskId: params.taskId,
        workspaceCwd: params.workspaceCwd,
        projectId: params.projectId,
        conversationId: params.conversationId,
        toolAfterPlan,
        abortSignal,
        skills,
        permittedMcps,
        orchestration,
        acpCommand: params.acpCommand,
        acpArgs: params.acpArgs,
        acpEnv: params.acpEnv,
        generationRunId: params.generationRunId,
        nativePermissionPolicy,
        readinessProbe: params.readinessProbe,
        isolatedEvaluation: isolated,
        structuredPublication: params.structuredPublication,
      });
      if (existingConnection) {
        Object.defineProperties(existingConnection, Object.getOwnPropertyDescriptors(replacement));
        const replacementModel = sessionModelByConnection.get(replacement);
        if (replacementModel) sessionModelByConnection.set(existingConnection, replacementModel);
        else sessionModelByConnection.delete(existingConnection);
        overrideModelByConnection.delete(existingConnection);
        previousSessionCostUsdByConnection.delete(existingConnection);
        connection = existingConnection;
      } else {
        connection = replacement;
      }
      bindExecutionContext();
      return sourceSessionId;
    };

    try {
      // A borrowed session may contain a previous retrieval or project identity.
      // Re-seed a fresh session instead of retaining conflicting instructions.
      const currentFingerprint = createHash('sha256').update(JSON.stringify(currentInstructionBlocks())).digest('hex');
      if (connection.contextSeeded && connection.contextInstructionFingerprint !== currentFingerprint) await replaceConnection();
      const initialContextWindow = connection.lastContextUsage?.contextWindow ?? knownAcpWindow;
      const initialEffectiveWindow = resolveEffectiveContextWindow(initialContextWindow, params.contextWindowCapTokens);
      const nextPromptTokens = Math.ceil(this.buildTransportPrompt([], userPrompt, []).length / ACP_ESTIMATED_CHARACTERS_PER_TOKEN);
      const estimatedInitialTokens = connection.contextSeeded
        ? (connection.lastContextUsage?.usedTokens ?? 0) + nextPromptTokens
        : Math.ceil(
            this.buildTransportPrompt(
              history,
              userPrompt,
              this.buildInstructionBlocks(
                agent,
                skills,
                agencyContext,
                memoryContext,
                conversationContext,
                knowledgeContext,
                sessionContext,
                taskMissionContext,
                Boolean(connection.orchestrationBridge),
                toolAfterPlan,
                (connection.workspaceBridge?.toolCount ?? 0) > 0,
                userPrompt,
                params.suppliedSkillIds,
              ),
            ).length / ACP_ESTIMATED_CHARACTERS_PER_TOKEN,
          );
      const initialThreshold = contextCompactionThreshold(initialEffectiveWindow);
      if (initialThreshold && estimatedInitialTokens >= initialThreshold) {
        const limitState = await this.emitContextLimit(params, estimatedInitialTokens, initialThreshold, initialEffectiveWindow!, {
          history,
          userPrompt,
          previousSummary: conversationContext,
          accumulatedText: '',
          streamParts: [],
        });
        const activityId = `acp-preflight:${Date.now()}`;
        yield {
          type: 'context-compaction-started',
          activityId,
          scope: 'preflight',
          iteration: 1,
          estimatedInputTokens: estimatedInitialTokens,
          safeInputTokens: initialThreshold,
        };
        try {
          currentConversationContext = await this.compactWithAcp(params, {
            history,
            userPrompt,
            previousSummary: conversationContext,
            accumulatedText: '',
            streamParts: [],
            limitState,
          });
          currentHistory = [];
          const sourceSessionId = await replaceConnection();
          const checkpoint = await this.persistAcpCheckpoint(params, {
            summary: currentConversationContext,
            iteration: 1,
            sourceSessionId,
            continuationSessionId: connection.sessionId,
            history,
            streamParts: [],
            usage: initialContextWindow
              ? {
                  usedTokens: estimatedInitialTokens,
                  contextWindow: initialContextWindow,
                  effectiveContextWindow: initialEffectiveWindow ?? initialContextWindow,
                }
              : null,
          });
          yield {
            type: 'context-compaction-completed',
            activityId,
            scope: 'preflight',
            iteration: 1,
            estimatedInputTokens: estimatedInitialTokens,
            safeInputTokens: initialThreshold,
            summary: currentConversationContext,
            fallbackUsed: false,
            checkpointId: checkpoint?.id,
          };
        } catch (error) {
          yield {
            type: 'context-compaction-failed',
            activityId,
            scope: 'preflight',
            iteration: 1,
            error: error instanceof Error ? error.message : String(error),
          };
          throw error;
        }
      }
      const serializedSkills = skills.map((skill) => ({
        id: skill.id,
        name: skill.name,
        description: skill.description,
        files: (skill.files ?? []).map((file) => ({ path: file.path })),
      }));
      const tools = permittedMcps;
      while (true) {
        const instructionBlocks = currentInstructionBlocks();
        const sentInstructionBlocks = connection.contextSeeded ? [] : instructionBlocks;
        const sentSystemPrompt = sentInstructionBlocks.find((block) => block.source === 'agent')?.content.trim() ?? '';
        const sentInstructionContexts = sentInstructionBlocks.filter((block) => block.source !== 'agent');
        const contextMessages = this.toContextMessages(connection.contextSeeded ? [] : currentHistory, currentUserPrompt);
        const promptText = this.buildTransportPrompt(connection.contextSeeded ? [] : currentHistory, currentUserPrompt, sentInstructionBlocks);
        connection.contextSeeded = true;
        connection.contextInstructionFingerprint = createHash('sha256').update(JSON.stringify(instructionBlocks)).digest('hex');
        await params.onContextReady?.({
          modelInput: {
            ...(sentSystemPrompt ? { systemPrompt: sentSystemPrompt } : {}),
            ...(sentInstructionContexts.length
              ? {
                  instructionContexts: snapshotInstructionBlocks(sentInstructionContexts),
                }
              : {}),
            messages: contextMessages.map(({ role, content, reasoning }) => ({
              role,
              content,
              ...(reasoning ? { reasoning } : {}),
            })),
          },
          requestMetadata: {
            composition: {
              requestedController: 'engine',
              effectiveController: 'generative',
              primaryEngines:
                params.agent.resolvedExecutionSequence?.map(({ type, id }) => ({
                  kind: type,
                  id,
                })) ?? [],
            },
            model: {
              provider: agent.acpProvider?.name ?? agent.acpProvider?.command ?? agent.acpCommand ?? 'ACP',
              ...((params.acpCommand ?? agent.acpProvider?.command ?? agent.acpCommand)
                ? {
                    command: params.acpCommand ?? agent.acpProvider?.command ?? agent.acpCommand,
                  }
                : {}),
            },
            providerEnvelope: {
              method: 'session/prompt',
              sessionId: connection.sessionId,
            },
            ...((params.workspaceCwd ?? connection.requestContext.workspaceCwd)
              ? {
                  workspace: {
                    cwd: params.workspaceCwd ?? connection.requestContext.workspaceCwd,
                  },
                }
              : {}),
            ...(serializedSkills.length ? { skills: serializedSkills } : {}),
            ...(connection.mcpServerNames.length ? { mcpServers: connection.mcpServerNames } : {}),
            ...(tools.length ? { tools } : {}),
            ...(connection.customToolResolutions?.length ? { customToolResolutions: connection.customToolResolutions } : {}),
          },
        });
        if (params.images?.length && this.asRecord(connection.discovery.agentCapabilities?.promptCapabilities)?.image !== true) {
          throw new Error('Este agente ACP não aceita imagens. Selecione um agente com suporte a imagens e envie novamente.');
        }
        await admission.enter();
        await activeCancellation?.settle();
        const promptCursor = new AcpPromptCursor(connection.iterator);
        activeCancellation = new AcpCooperativeCancel({
          process: connection.acpProcess,
          readline: connection.rl,
          cursor: promptCursor,
          sessionId: connection.sessionId,
          requestId: connection.requestId.current,
          signal: abortSignal,
          active: false,
        });
        let promptRequest: JsonRpcRequest;
        try {
          abortSignal?.throwIfAborted();
          onPromptSent?.();
          promptRequest = connection.writeRequest('session/prompt', {
            sessionId: connection.sessionId,
            prompt: [
              { type: 'text', text: promptText },
              ...(params.images ?? []).map((image) => ({
                type: 'image',
                ...image,
              })),
            ],
          });
        } catch (error) {
          await activeCancellation.settle();
          throw error;
        }
        activeCancellation.activate();
        totalPromptChars += promptText.length;
        let cancelForCompaction = false;
        const turnUsageCost: { latest: AcpUsageCost | null } = { latest: null };
        for await (const chunk of this.readPromptTurn(connection.iterator, promptRequest, connection.handleClientRequest, {
          cursor: promptCursor,
          cancellation: activeCancellation,
          generationRunId: params.generationRunId,
          abortSignal,
          writeResult: connection.writeResult,
          writeMethodNotFound: connection.writeMethodNotFound,
          toolInputTracker: connection.requestContext.toolInputTracker,
          pendingToolInputChunks: connection.pendingToolInputChunks,
          onPromptResult: (result) => {
            promptResultUsage = mergeExtractedAcpPromptUsage(promptResultUsage, extractAcpPromptUsage(result));
          },
          onUsageCost: (cost) => {
            turnUsageCost.latest = cost;
          },
        })) {
          if (chunk.type === 'tool-call' && chunk.toolCallId) await admission.toolStarted(chunk.toolCallId);
          if ((chunk.type === 'tool-result' || chunk.type === 'tool-error') && chunk.toolCallId) await admission.toolFinished(chunk.toolCallId);
          const observedChunk =
            chunk.type === 'tool-call' || chunk.type === 'tool-result' || chunk.type === 'tool-error'
              ? { ...chunk, occurredAt: new Date().toISOString() }
              : chunk;
          if (!isEphemeralStreamPartType(observedChunk.type)) {
            observedOutputActivity = true;
            if (params.transcriptRetention) params.transcriptRetention.append(streamParts, observedChunk);
            else streamParts.push(observedChunk);
          }
          if (chunk.type === 'text-delta') accumulatedText += chunk.text;
          if (chunk.type === 'context-usage') {
            const effectiveContextWindow = resolveEffectiveContextWindow(chunk.contextWindow, params.contextWindowCapTokens) ?? chunk.contextWindow;
            chunk.effectiveContextWindow = effectiveContextWindow;
            latestUsage = chunk;
            connection.lastContextUsage = {
              usedTokens: chunk.usedTokens,
              contextWindow: chunk.contextWindow,
            };
            await this.persistObservedAcpContextWindow(agent, chunk.contextWindow);
            if (!cancelForCompaction && chunk.usedTokens >= (contextCompactionThreshold(effectiveContextWindow) ?? Number.POSITIVE_INFINITY)) {
              cancelForCompaction = true;
              connection.writeNotification('session/cancel', {
                sessionId: connection.sessionId,
              });
            }
          }
          yield observedChunk;
        }
        await activeCancellation.settle();
        await admission.endTurn();
        if (turnUsageCost.latest && turnUsageCost.latest.currency === 'USD') {
          const previousCost = previousSessionCostUsdByConnection.get(connection) ?? 0;
          const delta = turnUsageCost.latest.amount >= previousCost ? turnUsageCost.latest.amount - previousCost : turnUsageCost.latest.amount;
          previousSessionCostUsdByConnection.set(connection, turnUsageCost.latest.amount);
          latestSessionUsageCostUsd = roundUsd((latestSessionUsageCostUsd ?? 0) + delta);
        }
        if (!cancelForCompaction) break;
        if (++compactionIteration > 3) throw new Error('ACP_CONTEXT_COMPACTION_DID_NOT_REDUCE_USAGE');

        const compactionParts = params.transcriptRetention?.externalized ? await params.resolveJournalTranscript?.() : streamParts;
        if (!compactionParts) throw new Error('JOURNAL_TRANSCRIPT_CONTEXT_UNAVAILABLE');
        const effectiveWindow = latestUsage?.effectiveContextWindow ?? latestUsage?.contextWindow;
        const limitState = effectiveWindow
          ? await this.emitContextLimit(params, latestUsage!.usedTokens, contextCompactionThreshold(effectiveWindow)!, effectiveWindow, {
              history,
              userPrompt,
              previousSummary: currentConversationContext,
              accumulatedText,
              streamParts: compactionParts,
            })
          : undefined;
        const activityId = `acp-mid-generation:${compactionIteration}:${Date.now()}`;
        yield {
          type: 'context-compaction-started',
          activityId,
          scope: 'mid-generation',
          iteration: compactionIteration,
        };
        try {
          const summary = await this.compactWithAcp(params, {
            history,
            userPrompt,
            previousSummary: currentConversationContext,
            accumulatedText,
            streamParts: compactionParts,
            limitState,
          });
          const sourceSessionId = await replaceConnection();
          const checkpoint = await this.persistAcpCheckpoint(params, {
            summary,
            iteration: compactionIteration,
            sourceSessionId,
            continuationSessionId: connection.sessionId,
            history,
            streamParts: compactionParts,
            usage: latestUsage,
          });
          yield {
            type: 'context-compaction-completed',
            activityId,
            scope: 'mid-generation',
            iteration: compactionIteration,
            summary,
            fallbackUsed: false,
            checkpointId: checkpoint?.id,
          };
          currentHistory = [];
          currentConversationContext = summary;
          currentUserPrompt = userPrompt;
        } catch (error) {
          yield {
            type: 'context-compaction-failed',
            activityId,
            scope: 'mid-generation',
            iteration: compactionIteration,
            error: error instanceof Error ? error.message : String(error),
          };
          throw error;
        }
      }

      abortSignal?.throwIfAborted();
      for (const intent of connection.orchestrationBridge?.drain() ?? []) {
        const toolCallId = `acp-orchestration-${randomUUID()}`;
        const callChunk: MessageStreamChunk = {
          type: 'tool-call',
          toolCallId,
          toolName: intent.toolName,
          input: intent.input,
        };
        const resultChunk: MessageStreamChunk = {
          type: 'tool-result',
          toolCallId,
          toolName: intent.toolName,
          output: intent.result,
        };
        if (params.transcriptRetention) {
          params.transcriptRetention.append(streamParts, callChunk);
          params.transcriptRetention.append(streamParts, resultChunk);
        } else streamParts.push(callChunk, resultChunk);
        yield callChunk;
        yield resultChunk;
      }

      if (!keepAlive) {
        connection.writeRequest('session/close', {
          sessionId: connection.sessionId,
        });
      }
      promptCompleted = true;
      yield { type: 'finish', finishReason: 'stop' };
    } finally {
      // Provider ownership remains charged while cancellation writes/reads and
      // actual process cleanup settle. A failed termination cannot free a lease.
      const cleanup = async () => {
        await activeCancellation?.settle();
        this.cleanupTerminals(connection.terminals);
        if (!keepAlive || !promptCompleted) {
          await this.closeConnection(connection, { closeSession: false, killProcess: true });
        }
        connection.requestContext.toolInputTracker?.reset();
        await admission.close();
      };
      try {
        await cleanup();
      } catch (error) {
        // A later owned-exit observation can retry cleanup proof, never inference
        // or another cancel notification. The first failure remains observable.
        const child = connection.acpProcess.child;
        let retrying = false;
        const retryOnExit = () => {
          if (retrying) return;
          retrying = true;
          child.removeListener('close', retryOnExit);
          void cleanup().catch(() => this.logger.error({ code: 'ACP_CANCELLATION_CLEANUP_FAILED' }, 'ACP cleanup remains incomplete after process exit'));
        };
        child.once('close', retryOnExit);
        if (child.exitCode != null || child.signalCode != null) queueMicrotask(retryOnExit);
        // biome-ignore lint/correctness/noUnsafeFinally: surface the original failure after arming exit cleanup.
        throw error;
      }
    }

    const diagnostics = connection.takeStderrDiagnostics
      ? connection.takeStderrDiagnostics()
      : connection.stderrOutput.trim()
        ? {
            text: connection.stderrOutput,
            discardedBytes: 0,
            retainedBytes: Buffer.byteLength(connection.stderrOutput),
            totalBytes: Buffer.byteLength(connection.stderrOutput),
          }
        : null;
    if (diagnostics && (diagnostics.text.trim() || diagnostics.discardedBytes)) {
      this.logger.warn(
        params.isolatedEvaluation
          ? `Isolated ACP emitted diagnostic stderr; retainedBytes=${diagnostics.retainedBytes} discardedBytes=${diagnostics.discardedBytes}`
          : `ACP emitted diagnostic stderr; newRetainedBytes=${diagnostics.retainedBytes} discardedBytes=${diagnostics.discardedBytes} totalBytes=${diagnostics.totalBytes}`,
      );
    }

    const usage = buildAcpGenerationUsage({
      agent,
      acpCommand: params.acpCommand,
      engine: params.engine,
      connection,
      promptResultUsage,
      latestSessionUsageCostUsd,
      latestContextUsage: latestUsage,
      totalPromptChars,
      accumulatedTextLength: accumulatedText.length,
      observedOutputActivity,
    });

    return {
      text: accumulatedText,
      streamParts,
      finishReason: 'stop',
      ...(usage ? { usage } : {}),
      ...(latestUsage
        ? {
            providerMetadata: {
              contextWindowSource: 'acp-usage-update',
              contextUsedTokens: latestUsage.usedTokens,
              effectiveContextWindow: latestUsage.effectiveContextWindow ?? latestUsage.contextWindow,
            },
          }
        : {}),
    };
  }

  private acpContextSignature(agent: AgentEntity): string {
    return createHash('sha256')
      .update(JSON.stringify(agent.acpOptions ?? {}))
      .digest('hex');
  }

  private async resolveKnownAcpContextWindow(agent: AgentEntity): Promise<number | null> {
    const providerId = agent.acpProvider?.id;
    if (!providerId || !this.dataSource) return null;
    const rows = (await this.dataSource.query(
      'SELECT lastObservedContextWindow AS contextWindow, lastObservedContextSignature AS signature FROM acp_provider_entity WHERE id = ? LIMIT 1',
      [providerId],
    )) as Array<{ contextWindow?: number | null; signature?: string | null }>;
    const row = rows[0];
    return row?.signature === this.acpContextSignature(agent) && typeof row.contextWindow === 'number' && row.contextWindow > 0 ? row.contextWindow : null;
  }

  private async persistObservedAcpContextWindow(agent: AgentEntity, contextWindow: number): Promise<void> {
    const providerId = agent.acpProvider?.id;
    if (!providerId || !this.dataSource) return;
    await this.dataSource.query(
      'UPDATE acp_provider_entity SET lastObservedContextWindow = ?, lastObservedContextSignature = ?, contextWindowObservedAt = CURRENT_TIMESTAMP WHERE id = ?',
      [contextWindow, this.acpContextSignature(agent), providerId],
    );
  }

  private async persistAcpCheckpoint(
    params: Parameters<AcpStreamAdapter['generateStream']>[0],
    input: {
      summary: string;
      iteration: number;
      sourceSessionId: string;
      continuationSessionId: string;
      history: MessageEntity[];
      streamParts: StoredStreamPart[];
      usage: {
        usedTokens: number;
        contextWindow: number;
        effectiveContextWindow?: number;
      } | null;
    },
  ) {
    const ownerId = params.conversationId ?? params.taskId;
    if (!ownerId || !this.contextCheckpoints) return null;
    const sourceReferences = [
      ...input.history.map((message) => `message:${message.id}`),
      ...input.streamParts.map((_, index) => `stream:${input.sourceSessionId}:${index}`),
    ];
    const digest = createHash('sha256').update(JSON.stringify(sourceReferences)).digest('hex');
    const summaryTokens = Math.ceil(input.summary.length / 4);
    return this.contextCheckpoints.append({
      ownerType: params.conversationId ? 'conversation' : 'execution',
      ownerId,
      idempotencyKey: `acp-mid-generation:${input.iteration}:${digest}`,
      reason: 'acp-context-window',
      sourceReferences,
      summary: input.summary,
      tokensBefore: input.usage?.usedTokens ?? 0,
      summaryTokens,
      tokensAfter: summaryTokens,
      modelMetadata: {
        backend: 'acp',
        provider: params.agent.acpProvider?.name ?? params.acpCommand ?? 'ACP',
        acpOptions: params.agent.acpOptions ?? {},
        contextWindow: input.usage?.contextWindow ?? null,
        effectiveContextWindow: input.usage?.effectiveContextWindow ?? null,
        sourceSessionId: input.sourceSessionId,
        continuationSessionId: input.continuationSessionId,
        stepId: params.stepId ?? null,
      },
      policyVersion: 'acp-context-compaction/v1',
      sources: input.history.map((message) => ({
        disposition: 'compacted' as const,
        sourceMessageId: message.id,
      })),
    });
  }

  private async emitContextLimit(
    params: AcpStreamParams,
    tokenCount: number,
    limitTokens: number,
    contextWindow: number,
    source: { history: MessageEntity[]; userPrompt: string; previousSummary: string; accumulatedText: string; streamParts: StoredStreamPart[] },
  ): Promise<Record<string, unknown> | undefined> {
    const sink = this.moduleRef?.get(ScopedLifecycleSink, { strict: false });
    if (!sink || !params.projectId) return undefined;
    return sink.execute(
      {
        boundary: 'context',
        phase: 'before',
        eventName: 'context_limit_reached',
        operationKind: 'compression',
        operationId: `acp-context-limit:${params.conversationId ?? params.agent.id}:${Date.now()}`,
        runId: params.generationRunId,
        planRevision: 0,
        projectId: params.projectId,
        agentId: params.agent.id,
        signal: params.abortSignal,
      },
      {
        context: {
          tokenCount,
          limitTokens,
          contextWindow,
          conversationId: params.conversationId,
          sourceText: JSON.stringify({ contextUsage: { tokenCount, limitTokens, contextWindow }, conversationId: params.conversationId, ...source }),
        },
      },
    );
  }

  private async compactWithAcp(
    params: Parameters<AcpStreamAdapter['generateStream']>[0],
    context: {
      history: MessageEntity[];
      userPrompt: string;
      previousSummary: string;
      accumulatedText: string;
      streamParts: StoredStreamPart[];
      limitState?: Record<string, unknown>;
    },
  ): Promise<string> {
    const runPaused = async <T>(fn: () => Promise<T>): Promise<T> => {
      if (!params.generationRunId) return fn();
      return this.streamIdlePauseTracker.runPaused(params.generationRunId, 'compaction', fn);
    };
    return runPaused(async () => {
      const source = JSON.stringify({
        previousSummary: context.previousSummary || undefined,
        history: context.history.map((message) => ({ role: message.role, content: message.content, input: message.input })),
        currentRequest: context.userPrompt,
        partialResponse: context.accumulatedText,
        executionParts: context.streamParts.filter((part) => part.type === 'tool-call' || part.type === 'tool-result' || part.type === 'tool-error'),
      });
      const sink = this.moduleRef?.get(ScopedLifecycleSink, { strict: false });
      const content = this.moduleRef?.get(HookContentStore, { strict: false });
      const event = {
        boundary: 'context' as const,
        phase: 'before' as const,
        operationKind: 'compression',
        operationId: `acp-compression:${params.conversationId ?? params.agent.id}`,
        runId: params.generationRunId,
        planRevision: 0,
        projectId: params.projectId,
        agentId: params.agent.id,
        signal: params.abortSignal,
      };
      const selectionFromState = (state?: Record<string, unknown>) => {
        const reference = (state?.context as { messages?: unknown } | undefined)?.messages;
        return content && typeof reference === 'string' ? content.take(reference) : '';
      };
      let selected = selectionFromState(context.limitState);
      if (context.limitState !== undefined && !selected) throw new Error('ACP_CONTEXT_LIMIT_COMPRESSION_NOT_CONFIGURED');
      if (!selected && sink && params.projectId) {
        const state = await sink.execute(event, { context: { sourceText: source, conversationId: params.conversationId } });
        selected = selectionFromState(state);
        if (!selected) throw new Error('ACP_CONTEXT_COMPRESSION_HOOK_REQUIRED');
      }
      const hookSummary = decodeCompressionHookResult(selected);
      if (hookSummary) {
        await sink?.execute({ ...event, phase: 'after' }, {});
        return hookSummary;
      }
      const prompt = decodeCompressionHookSelection(selected);
      const isolatedCwd = await mkdtemp(resolve(tmpdir(), 'lilka-acp-compaction-'));
      const isolatedAgent = {
        ...params.agent,
        toolCallPermissions: [],
      } as AgentEntity;
      let connection: AcpLiveConnection | null = null;
      const compactionAdmission = new InferencePhaseAdmission({
        team: params.admissionTeamId ?? params.generationRunId ?? params.agent.id,
        provider:
          params.agent.acpProvider?.id ??
          createHash('sha256')
            .update(params.acpCommand ?? params.agent.acpCommand ?? 'ACP')
            .digest('hex'),
        signal: params.abortSignal,
        journal: admissionJournalFor(this.dataSource),
      });
      try {
        connection = await this.openConnection({
          agent: isolatedAgent,
          workspaceCwd: isolatedCwd,
          projectId: undefined,
          toolAfterPlan: EMPTY_TOOL_AFTER_PLAN,
          abortSignal: params.abortSignal,
          skills: [],
          permittedMcps: [],
          acpCommand: params.acpCommand,
          acpArgs: params.acpArgs,
          acpEnv: params.acpEnv,
        });
        await compactionAdmission.enter();
        params.abortSignal?.throwIfAborted();
        const request = connection.writeRequest('session/prompt', {
          sessionId: connection.sessionId,
          prompt: [
            {
              type: 'text',
              text: `${prompt?.systemPrompt ?? CODEX_COMPACTION_PROMPT}\n\n${prompt?.taskPrompt ?? ''}\n\n${source}`,
            },
          ],
        });
        let summary = '';
        for await (const chunk of this.readPromptTurn(connection.iterator, request, connection.handleClientRequest, {
          toolInputTracker: connection.requestContext.toolInputTracker,
          pendingToolInputChunks: connection.pendingToolInputChunks,
          writeResult: connection.writeResult,
          writeMethodNotFound: connection.writeMethodNotFound,
        })) {
          if (chunk.type === 'tool-call' || chunk.type === 'tool-result' || chunk.type === 'tool-error') {
            throw new Error('ACP_CONTEXT_COMPACTION_TOOL_CALL_REJECTED');
          }
          if (chunk.type === 'text-delta') summary += chunk.text;
        }
        if (!summary.trim()) throw new Error('ACP_CONTEXT_COMPACTION_EMPTY_SUMMARY');
        await sink?.execute({ ...event, phase: 'after' }, {});
        return summary.trim();
      } finally {
        try {
          await compactionAdmission.close();
        } finally {
          if (connection)
            await this.closeConnection(connection, {
              closeSession: true,
              killProcess: true,
            }).catch(() => undefined);
          await rm(isolatedCwd, { recursive: true, force: true });
        }
      }
    });
  }

  async openConnection(inputParams: OpenAcpConnectionParams): Promise<AcpLiveConnection> {
    const params: OpenAcpConnectionParams = inputParams.isolatedEvaluation
      ? {
          ...inputParams,
          taskId: undefined,
          projectId: undefined,
          conversationId: undefined,
          generationRunId: undefined,
          skills: [],
          permittedMcps: [],
          orchestration: undefined,
          toolAfterPlan: EMPTY_TOOL_AFTER_PLAN,
          nativePermissionPolicy: 'deny',
          agent: { ...inputParams.agent, toolCallPermissions: [] },
        }
      : inputParams;
    const key = acpSetupBudget.key({
      command: params.acpCommand ?? params.agent.acpCommand,
      args: params.acpArgs ?? params.agent.acpArgs,
      env: params.acpEnv ?? params.agent.acpEnv,
      provider: params.agent.acpProvider,
      options: params.agent.acpOptions,
    });
    return acpSetupBudget.run(
      key,
      (signal) => this.openConnectionOnce({ ...params, abortSignal: signal }),
      (error) => this.isTransientAcpSessionError(error),
      params.abortSignal,
      (attempt) => this.logger.warn({ attempt, configuration: key.slice(0, 12) }, 'ACP setup retry'),
      (connection) => this.closeConnection(connection, { closeSession: true, killProcess: true }),
    );
  }

  private isTransientAcpSessionError(error: unknown): boolean {
    if (!(error instanceof Error)) return false;
    const message = error.message.toLowerCase();
    if (/auth|credential|permission|unauthorized|forbidden|abort|cancel/.test(message)) return false;
    return (
      message.includes('session/new') ||
      message.includes('initialize') ||
      message.includes('failed to initialize') ||
      message.includes('internal error') ||
      message.includes('-32603') ||
      message.includes('econnreset') ||
      message.includes('econnrefused') ||
      // Transient process-launch failures (descriptor pressure): retry the spawn.
      message.includes('ebadf') ||
      message.includes('failed to spawn') ||
      message.includes('exited before')
    );
  }

  private async openConnectionOnce(params: OpenAcpConnectionParams): Promise<AcpLiveConnection> {
    const { agent, workspaceCwd, abortSignal } = params;
    const inEvalSandbox = Boolean(params.evalSandbox?.enabled || isEvalSandboxEnv());
    const sandboxPolicy: EvalSandboxPolicy | undefined = params.evalSandbox?.enabled
      ? params.evalSandbox
      : inEvalSandbox && workspaceCwd
        ? { enabled: true, rootDir: workspaceCwd, allowShell: true, allowNetwork: false }
        : undefined;
    const orchestration = params.isolatedEvaluation || inEvalSandbox ? undefined : params.orchestration;
    if (params.isolatedEvaluation && !params.structuredPublication) throw new Error('Isolated ACP requires structured publication');
    if (params.taskId && !this.curationPolicy) throw new Error('ACP task tool authorization unavailable');
    const curationAllowed = await this.curationPolicy?.allowedTools(params.taskId);
    const toolAfterPlan = params.isolatedEvaluation ? EMPTY_TOOL_AFTER_PLAN : (params.toolAfterPlan ?? EMPTY_TOOL_AFTER_PLAN);
    const requestId = { current: 0 };
    const stderrOutput = new AcpDiagnosticBuffer();
    const terminals = new Map<string, AcpTerminalHandle>();
    const clientCapabilities = this.resolveClientCapabilities(params.isolatedEvaluation ? [] : (agent.toolCallPermissions ?? []), {
      disableNativeTerminal: true,
      disableNativeFs: true,
    });
    const toolInputTracker = new AcpToolInputTracker(true);
    const pendingToolInputChunks: MessageStreamChunk[] = [];
    const enqueueToolInput = (chunk: MessageStreamChunk | null) => {
      if (chunk) pendingToolInputChunks.push(chunk);
    };
    const requestContext: AcpIncomingRequestContext = {
      clientCapabilities,
      nativePermissionPolicy: params.isolatedEvaluation ? 'deny' : params.nativePermissionPolicy,
      evalSandbox: sandboxPolicy,
      workspaceCwd,
      projectId: params.projectId,
      agentId: params.agent.id,
      conversationId: params.conversationId,
      sessionId: params.conversationId ?? params.taskId,
      terminals,
      toolAfterPlan,
      generationRunId: params.generationRunId,
      abortSignal,
      toolInputTracker,
      enqueueToolInput,
    };
    const runId = params.generationRunId;
    const bridgePauseHooks = runId
      ? {
          onExecuteStart: () => this.streamIdlePauseTracker.enter(runId),
          onExecuteEnd: () => this.streamIdlePauseTracker.exit(runId),
        }
      : undefined;
    const orchestrationBridge = orchestration ? new AcpOrchestrationBridge(orchestration, bridgePauseHooks) : null;
    const customToolResolutions: CustomToolResolution[] = [];
    const publicationBridge = params.structuredPublication ? new AcpStructuredPublicationBridge(params.structuredPublication) : null;
    const workspaceBridge =
      params.isolatedEvaluation || params.readinessProbe
        ? null
        : await this.createWorkspaceBridge(
            agent,
            params.projectId,
            clientCapabilities,
            toolAfterPlan,
            enqueueToolInput,
            toolInputTracker,
            runId,
            (resolution) => customToolResolutions.push({ ...resolution, delivery: 'mcp' }),
            params.taskId,
            workspaceCwd,
            params.userPrompt,
            params.skills,
            params.abortSignal,
            params.subagentExecutionContext,
            params.stationHarness,
          );
    const acpProcess = this.processManager.spawn(agent, abortSignal, {
      command: params.acpCommand ?? undefined,
      args: params.acpArgs ?? undefined,
      env: inEvalSandbox ? injectEvalSandboxEnv(params.acpEnv ?? agent.acpEnv) : (params.acpEnv ?? undefined),
      ...(params.isolatedEvaluation ? { isolatedEvaluation: { cwd: workspaceCwd ?? '', publicationToolName: params.structuredPublication!.name } } : {}),
    });
    acpProcess.stdin.on('error', () => this.logger.warn({ code: 'ACP_STDIN_WRITE_FAILED' }, 'ACP stdin write failed'));
    if (!(acpProcess.stdout instanceof Readable)) throw new Error('ACP stdout must be a raw readable stream');
    const rl = createBoundedAcpReader(acpProcess.stdout);
    const iterator = rl[Symbol.asyncIterator]();
    const mcpObservabilityBridges: AcpMcpObservabilityBridge[] = [];

    const writeRequest = (method: string, requestParams: Record<string, unknown>): JsonRpcRequest => {
      const request: JsonRpcRequest = {
        jsonrpc: '2.0',
        id: requestId.current++,
        method,
        params: requestParams,
      };
      acpProcess.stdin.write(`${JSON.stringify(request)}\n`);
      return request;
    };

    const writeNotification = (method: string, params: Record<string, unknown>) => {
      acpProcess.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
    };

    const writeError = (id: number | string, code: number, message: string) => {
      acpProcess.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`);
    };

    const writeMethodNotFound = (id: number | string, method?: string) => {
      writeError(id, -32601, `Lilka ACP client does not implement ${method ?? 'this method'}`);
    };

    const writeResult = (id: number | string, result: unknown) => {
      acpProcess.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
    };

    const handleClientRequest = (message: JsonRpcMessage) => {
      const runId = requestContext.generationRunId;
      if (!runId) return this.handleIncomingClientRequest(message, requestContext, writeResult, writeMethodNotFound, writeError);
      return this.streamIdlePauseTracker.runPaused(runId as UUID, 'client-request', () =>
        this.handleIncomingClientRequest(message, requestContext, writeResult, writeMethodNotFound, writeError),
      );
    };

    acpProcess.stderr.on('data', (chunk: Buffer) => {
      stderrOutput.append(chunk);
    });

    try {
      const initializeRequest = writeRequest('initialize', {
        protocolVersion: 1,
        clientCapabilities: {
          ...clientCapabilities,
          elicitation: { form: {} },
          // Opt into the ACP "parameterized model picker": agents that support it (Cursor, Claude)
          // then expose per-model parameters (reasoning effort, context window, thinking, …) as
          // first-class `session/set_config_option` config options with clean model ids, instead of
          // baking them into a single opaque `model` value. Agents that don't support it ignore this.
          _meta: { parameterizedModelPicker: true },
        },
        clientInfo: {
          name: 'lilka',
          title: 'Lilka',
          version: '0.0.0',
        },
      });
      const initializeResult = await this.readUntilResponsePaused(runId, iterator, initializeRequest, handleClientRequest);

      // ACP agents that advertise `authMethods` (e.g. Cursor's `cursor_login`)
      // will silently never answer `session/new` until the client authenticates.
      // Perform the handshake up front using the first available method.
      await this.authenticateIfRequired(initializeResult, {
        writeRequest,
        readUntilResponse: (request) => this.readUntilResponsePaused(runId, iterator, request, handleClientRequest),
      });

      const orchestrationMcp = orchestrationBridge ? await orchestrationBridge.open() : null;
      const publicationMcp = publicationBridge ? await publicationBridge.open(params.isolatedEvaluation ? { isolatedCwd: workspaceCwd } : {}) : null;
      const workspaceMcp = workspaceBridge && workspaceBridge.toolCount > 0 ? await workspaceBridge.open() : null;
      const observedMcpServers: AcpMcpServerConfig[] = [];
      const mcpServerNames = [
        ...observedMcpServers.map((server) => server.name),
        ...(orchestrationMcp ? [orchestrationMcp.name] : []),
        ...(workspaceMcp ? [workspaceMcp.name] : []),
        ...(publicationMcp ? [publicationMcp.name] : []),
      ];
      const sessionRequest = writeRequest('session/new', {
        cwd: workspaceCwd || process.cwd(),
        mcpServers: [
          ...observedMcpServers,
          ...(orchestrationMcp ? [orchestrationMcp] : []),
          ...(workspaceMcp ? [workspaceMcp] : []),
          ...(publicationMcp ? [publicationMcp] : []),
        ],
      });
      let availableCommands: AcpDiscoveryResult['availableCommands'] = [];
      const sessionResult = await this.readUntilResponsePaused(runId, iterator, sessionRequest, handleClientRequest, (update) => {
        const next = this.parseAvailableCommandsUpdate(update);
        if (next) availableCommands = next;
      });
      const sessionId = this.extractSessionId(sessionResult);
      const sessionModelId = this.extractSessionModelId(sessionResult);
      requestContext.sessionId = sessionId;

      const applied = await this.applySavedAcpOptions({
        sessionId,
        sessionResult,
        acpOptions: agent.acpOptions,
        strict: params.isolatedEvaluation,
        lockAgentMode:
          params.isolatedEvaluation && basename(isolatedAcpExecutableFingerprint(params.acpCommand ?? agent.acpCommand ?? '').configuredPath) === 'kiro-cli',
        writeRequest,
        readUntilResponse: (request) => this.readUntilResponsePaused(runId, iterator, request, handleClientRequest),
      });

      // Prefer the option set that reflects the applied saved options (model-dependent params
      // included); fall back to the initial session/new discovery when nothing was applied.
      const baseDiscovery = this.parseDiscoveryOptions(sessionResult);
      const appliedDiscovery = applied
        ? {
            configOptions: applied.configOptions,
            modes: this.hasConfigModeOption(applied.configOptions)
              ? null
              : applied.modeApplied && baseDiscovery.modes
                ? { ...baseDiscovery.modes, currentModeId: applied.modeApplied }
                : baseDiscovery.modes,
          }
        : baseDiscovery;

      const discovery: AcpDiscoveryResult = {
        ok: true,
        error: null,
        ...appliedDiscovery,
        availableCommands,
        agentCapabilities: this.asRecord(this.asRecord(initializeResult)?.agentCapabilities),
      };

      // The setup signal belongs to one generation. A warm session (including
      // a replacement created during compaction) can outlive that generation.
      // Prompt reads/finally own cancellation after initialization completes.
      acpProcess.detachAbortSignal?.();
      const liveConnection: AcpLiveConnection = {
        acpProcess,
        rl,
        iterator,
        sessionId,
        requestId,
        terminals,
        requestContext,
        orchestrationBridge,
        workspaceBridge,
        publicationBridge,
        isolatedAgentMode:
          params.isolatedEvaluation && basename(isolatedAcpExecutableFingerprint(params.acpCommand ?? agent.acpCommand ?? '').configuredPath) === 'kiro-cli'
            ? ISOLATED_KIRO_AGENT_NAME
            : undefined,
        customToolResolutions,
        mcpObservabilityBridges,
        pendingToolInputChunks,
        get stderrOutput() {
          return stderrOutput.snapshot().text;
        },
        takeStderrDiagnostics: () => stderrOutput.drain(),
        mcpServerNames,
        discovery,
        contextSeeded: false,
        lastContextUsage: null,
        writeRequest,
        writeNotification,
        writeResult,
        writeMethodNotFound,
        handleClientRequest,
      };
      if (sessionModelId) sessionModelByConnection.set(liveConnection, sessionModelId);
      return liveConnection;
    } catch (error) {
      await orchestrationBridge?.close().catch(() => undefined);
      await workspaceBridge?.close().catch(() => undefined);
      await publicationBridge?.close().catch(() => undefined);
      if (params.isolatedEvaluation && error instanceof Error && stderrOutput.snapshot().text.trim()) {
        const diagnostics = stderrOutput.snapshot();
        error = new Error(`${error.message}; ACP_ISOLATED_STDERR: retainedBytes=${diagnostics.retainedBytes} discardedBytes=${diagnostics.discardedBytes}`);
      }
      await Promise.all(mcpObservabilityBridges.map((bridge) => bridge.close().catch(() => undefined)));
      try {
        rl.close();
        await (acpProcess.terminate ? acpProcess.terminate() : acpProcess.kill());
        await rl.closed;
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], 'ACP setup and process cleanup failed');
      }
      throw error;
    }
  }

  async closeConnection(connection: AcpLiveConnection, options: { closeSession?: boolean; killProcess?: boolean } = {}): Promise<void> {
    const closeSession = options.closeSession ?? true;
    const killProcess = options.killProcess ?? true;

    if (closeSession) {
      try {
        connection.writeRequest('session/close', {
          sessionId: connection.sessionId,
        });
      } catch {
        /* process may already be gone */
      }
    }

    this.cleanupTerminals(connection.terminals);
    let closed: PromiseSettledResult<unknown>[] = [];
    try {
      closed = await Promise.allSettled([
        connection.orchestrationBridge?.close(),
        connection.workspaceBridge?.close(),
        connection.publicationBridge?.close(),
        ...connection.mcpObservabilityBridges.map((bridge) => bridge.close()),
      ]);
    } finally {
      try {
        connection.rl.close();
      } finally {
        if (killProcess) await (connection.acpProcess.terminate ? connection.acpProcess.terminate() : connection.acpProcess.kill());
        if ('closed' in connection.rl && connection.rl.closed instanceof Promise) await connection.rl.closed;
      }
    }
    connection.requestContext.toolInputTracker?.reset();
    if (closed.some((result) => result.status === 'rejected')) throw new Error('ACP resource cleanup failed');
  }

  toDiscoveryResult(connection: AcpLiveConnection): AcpDiscoveryResult {
    const child = connection.acpProcess.child;
    if (child && (child.killed || child.exitCode != null || child.signalCode != null)) {
      return { ...connection.discovery, ok: false, error: 'ACP process is no longer running; create a fresh session' };
    }
    return connection.discovery;
  }

  /**
   * Applies a single config option (or legacy mode) to an already-open live session and returns
   * the refreshed discovery. Per the ACP spec, `session/set_config_option` responds with the
   * *complete* updated `configOptions` list, which lets Agents reflect dependent changes — e.g.
   * switching the model surfaces that model's reasoning/context options. We therefore parse the
   * response (and any `config_option_update` notification received while awaiting it) and store it
   * back on `connection.discovery`, so the chat surface can update options in place without
   * tearing down and re-warming the session.
   */
  async applyConfigOptionOnConnection(
    connection: AcpLiveConnection,
    change: {
      optionId: string;
      value: string | boolean;
      kind: 'config' | 'mode';
    },
  ): Promise<AcpDiscoveryResult> {
    const { sessionId, iterator, writeRequest, handleClientRequest, discovery } = connection;
    const changedOption = discovery.configOptions.find((option) => option.id === change.optionId);
    if (
      connection.isolatedAgentMode &&
      (change.kind === 'mode' ||
        [change.optionId, changedOption?.name, changedOption?.category].some((value) => ['mode', 'agent'].includes(String(value).trim().toLowerCase()))) &&
      change.value !== connection.isolatedAgentMode
    )
      throw new Error('Isolated Kiro agent mode cannot be changed');
    if (
      connection.isolatedAgentMode &&
      (change.kind === 'mode' ||
        [change.optionId, changedOption?.name, changedOption?.category].some((value) => ['mode', 'agent'].includes(String(value).trim().toLowerCase())))
    )
      return discovery;
    const notification: { options: AcpConfigOption[] | null } = {
      options: null,
    };
    const onSessionUpdate = (update: unknown) => {
      const parsed = this.parseConfigOptionUpdate(update);
      if (parsed) notification.options = parsed;
    };

    if (change.kind === 'mode') {
      const request = writeRequest('session/set_mode', {
        sessionId,
        modeId: String(change.value),
      });
      await this.readUntilResponse(iterator, request, handleClientRequest, onSessionUpdate);
      // Legacy modes have no config-options response; reflect the new current mode locally.
      const nextModes: AcpSessionModeState | null = discovery.modes ? { ...discovery.modes, currentModeId: String(change.value) } : discovery.modes;
      connection.discovery = { ...discovery, modes: nextModes };
      return connection.discovery;
    }

    const existing = discovery.configOptions.find((option) => option.id === change.optionId);
    const request = writeRequest(
      'session/set_config_option',
      this.buildSetConfigOptionParams(
        sessionId,
        existing ?? {
          id: change.optionId,
          name: change.optionId,
          type: typeof change.value === 'boolean' ? 'boolean' : 'select',
        },
        change.value,
      ),
    );
    const response = await this.readUntilResponse(iterator, request, handleClientRequest, onSessionUpdate);

    // The response is authoritative and carries the complete config-option state; fall back to a
    // notification-provided state, then to a locally patched value if the agent returned nothing.
    const responseOptions = this.parseConfigOptions(response);
    if (
      connection.isolatedAgentMode &&
      ((this.parseSessionModes(response)?.currentModeId && this.parseSessionModes(response)?.currentModeId !== connection.isolatedAgentMode) ||
        responseOptions.some(
          (option) =>
            [option.id, option.name, option.category].some((value) => ['mode', 'agent'].includes(String(value).trim().toLowerCase())) &&
            option.currentValue !== connection.isolatedAgentMode,
        ))
    )
      throw new Error('Isolated Kiro changed its owned publication agent');
    const nextConfigOptions =
      responseOptions.length > 0
        ? responseOptions
        : notification.options && notification.options.length > 0
          ? notification.options
          : discovery.configOptions.map((option) => (option.id === change.optionId ? { ...option, currentValue: change.value } : option));

    if (connection.isolatedAgentMode) {
      if (!responseOptions.length && !notification.options?.length) throw new Error('Isolated ACP did not confirm the configuration change');
      if (
        nextConfigOptions.some(
          (option) =>
            [option.id, option.name, option.category].some((value) => ['mode', 'agent'].includes(String(value).trim().toLowerCase())) &&
            option.currentValue !== connection.isolatedAgentMode,
        )
      )
        throw new Error('Isolated Kiro changed its owned publication agent');
    }
    connection.discovery = {
      ...discovery,
      configOptions: nextConfigOptions,
      // If the ACP now exposes a config-mode option, prefer it over the legacy modes surface.
      modes: this.hasConfigModeOption(nextConfigOptions) ? null : discovery.modes,
    };
    const updatedModelOption = nextConfigOptions.find(
      (option) => (option.category ?? '').trim().toLowerCase() === 'model' || option.id.trim().toLowerCase() === 'model',
    );
    if (updatedModelOption && typeof updatedModelOption.currentValue === 'string' && updatedModelOption.currentValue.trim()) {
      overrideModelByConnection.set(connection, updatedModelOption.currentValue.trim());
    } else if (change.optionId.trim().toLowerCase() === 'model' && typeof change.value === 'string' && change.value.trim()) {
      overrideModelByConnection.set(connection, change.value.trim());
    }
    return connection.discovery;
  }

  private parseConfigOptionUpdate(update: unknown): AcpConfigOption[] | null {
    const record = this.asRecord(update);
    if (record?.sessionUpdate !== 'config_option_update') return null;
    return this.parseConfigOptions(record);
  }

  private async readUntilResponsePaused(
    runId: UUID | undefined,
    iterator: AsyncIterator<string>,
    request: JsonRpcRequest,
    handleClientRequest: (message: JsonRpcMessage) => Promise<void>,
    onSessionUpdate?: (update: unknown) => void,
  ): Promise<unknown> {
    if (!runId) return this.readUntilResponse(iterator, request, handleClientRequest, onSessionUpdate);
    return this.streamIdlePauseTracker.runPaused(runId, 'connection-setup', () =>
      this.readUntilResponse(iterator, request, handleClientRequest, onSessionUpdate),
    );
  }

  private async readUntilResponse(
    iterator: AsyncIterator<string>,
    request: JsonRpcRequest,
    handleClientRequest: (message: JsonRpcMessage) => Promise<void>,
    onSessionUpdate?: (update: unknown) => void,
  ): Promise<unknown> {
    while (true) {
      await yieldToEventLoop();
      const next = await iterator.next();
      if (next.done) throw new Error(`ACP process exited before ${request.method} completed`);
      const message = this.parseMessage(next.value);
      if (!message) continue;

      if ((typeof message.id === 'number' || typeof message.id === 'string') && message.method) {
        await handleClientRequest(message);
        continue;
      }

      if (message.method === 'session/update') {
        onSessionUpdate?.(message.params?.update);
        continue;
      }

      if (message.id === request.id) {
        if (message.error) throw new Error(`ACP ${request.method} failed: ${JSON.stringify(message.error)}`);
        return message.result;
      }
    }
  }

  private async *readPromptTurn(
    iterator: AsyncIterator<string>,
    request: JsonRpcRequest,
    handleClientRequest: (message: JsonRpcMessage) => Promise<void>,
    promptContext?: {
      generationRunId?: UUID;
      abortSignal?: AbortSignal;
      cursor?: AcpPromptCursor;
      cancellation?: AcpCooperativeCancel;
      writeResult: (id: number | string, result: unknown) => void;
      writeMethodNotFound: (id: number | string, method?: string) => void;
      toolInputTracker?: AcpToolInputTracker;
      pendingToolInputChunks?: MessageStreamChunk[];
      onPromptResult?: (result: unknown) => void;
      onUsageCost?: (cost: AcpUsageCost) => void;
    },
  ): AsyncGenerator<MessageStreamChunk> {
    const mapperRetention = new AcpMapperRetention(4 * 1024 * 1024);
    const sessionUpdateMapper = new AcpSessionUpdateMapper((value) => this.extractText(value), mapperRetention, promptContext?.onUsageCost);
    try {
      while (true) {
        await yieldToEventLoop();
        const next = promptContext?.cursor
          ? await promptContext.cursor.next(promptContext.abortSignal)
          : await nextAcpMessage(iterator, promptContext?.abortSignal);
        if (next.done) throw new Error('ACP process exited before session/prompt completed');
        const message = this.parseMessage(next.value);
        if (!message) continue;

        if ((typeof message.id === 'number' || typeof message.id === 'string') && message.method) {
          if (promptContext && this.isUserPromptMethod(message.method)) {
            yield* this.handleIncomingUserPrompt(message, promptContext);
          } else {
            await handleClientRequest(message);
            yield* this.flushPendingToolInputChunks(promptContext);
          }
          continue;
        }

        if (message.method === 'session/update') {
          for (const mappedChunk of sessionUpdateMapper.map(message.params?.update)) {
            const chunk = promptContext?.toolInputTracker?.reconcileAuthoritativeResult(mappedChunk) ?? mappedChunk;
            if (chunk.type === 'tool-call' && chunk.toolCallId && promptContext?.toolInputTracker) {
              promptContext.toolInputTracker.registerToolCall(chunk.toolCallId, chunk.toolName, chunk.acpKind ?? undefined, chunk.input);
            }
            if (chunk.type === 'tool-call' && chunk.toolCallId && promptContext?.generationRunId) {
              this.streamIdlePauseTracker.markToolStarted(promptContext.generationRunId, chunk.toolCallId);
            }
            if ((chunk.type === 'tool-result' || chunk.type === 'tool-error') && chunk.toolCallId && promptContext?.generationRunId) {
              this.streamIdlePauseTracker.markToolFinished(promptContext.generationRunId, chunk.toolCallId);
            }
            yield chunk;
            yield* this.flushPendingToolInputChunks(promptContext);
          }
          continue;
        }

        if (message.id === request.id) {
          promptContext?.cancellation?.markPromptResponseComplete();
          yield* this.flushPendingToolInputChunks(promptContext);
          if (message.error) throw new Error(`ACP session/prompt failed: ${JSON.stringify(message.error)}`);
          promptContext?.onPromptResult?.(message.result);
          if (promptContext?.generationRunId) this.streamIdlePauseTracker.clearInFlightTools(promptContext.generationRunId);
          return;
        }
      }
    } finally {
      sessionUpdateMapper.close();
    }
  }

  private isUserPromptMethod(method: string): boolean {
    return method === 'cursor/ask_question' || method === 'elicitation/create';
  }

  private toUserPromptChunk(prompt: AcpUserPrompt): MessageStreamChunk {
    return {
      type: 'acp-user-prompt',
      requestId: prompt.requestId,
      toolCallId: prompt.toolCallId,
      title: prompt.title,
      method: prompt.method,
      questions: prompt.questions,
      status: 'pending',
    };
  }

  private toUserPromptResolvedChunk(prompt: AcpUserPrompt, response: AcpUserPromptResponse): MessageStreamChunk {
    return {
      type: 'acp-user-prompt-resolved',
      requestId: prompt.requestId,
      outcome: response.outcome,
      answers: response.answers,
    };
  }

  private async *handleIncomingUserPrompt(
    message: JsonRpcMessage,
    context: {
      generationRunId?: UUID;
      abortSignal?: AbortSignal;
      cursor?: AcpPromptCursor;
      cancellation?: AcpCooperativeCancel;
      writeResult: (id: number | string, result: unknown) => void;
      writeMethodNotFound: (id: number | string, method?: string) => void;
    },
  ): AsyncGenerator<MessageStreamChunk> {
    const id = message.id;
    const method = message.method;
    if ((typeof id !== 'number' && typeof id !== 'string') || !method) return;
    if (!context.generationRunId) {
      context.writeMethodNotFound(id, method);
      return;
    }

    const params = message.params as Record<string, unknown> | undefined;
    const prompt =
      method === 'cursor/ask_question'
        ? mapCursorAskQuestionParams(params, {
            runId: context.generationRunId,
            rpcId: id,
          })
        : mapElicitationCreateParams(params, {
            runId: context.generationRunId,
            rpcId: id,
          });
    if (!prompt) {
      context.writeResult(
        method === 'elicitation/create' ? id : id,
        method === 'elicitation/create' ? { action: 'decline' } : { outcome: { outcome: 'skipped' } },
      );
      return;
    }

    const endHumanResponse = context.cancellation?.beginHumanResponse();
    let responseAttempted = false;
    try {
      yield this.toUserPromptChunk(prompt);
      const response = await this.acpUserPromptCoordinator.waitForResponse({
        runId: context.generationRunId,
        rpcId: id,
        prompt,
        abortSignal: context.abortSignal,
      });
      const result = prompt.method === 'cursor/ask_question' ? toCursorAskQuestionResponse(response) : toElicitationCreateResponse(response, prompt);
      responseAttempted = true;
      if (context.cancellation) await context.cancellation.writeHumanResult(id, result);
      else context.writeResult(id, result);
      yield this.toUserPromptResolvedChunk(prompt, response);
    } finally {
      try {
        if (!responseAttempted) {
          // Consumer return can close the suspended yield without aborting the
          // run signal. Retire the outstanding human RPC before session cancel.
          responseAttempted = true;
          const response: AcpUserPromptResponse = { outcome: 'cancelled' };
          const result = prompt.method === 'cursor/ask_question' ? toCursorAskQuestionResponse(response) : toElicitationCreateResponse(response, prompt);
          if (context.cancellation) {
            const write = context.cancellation.writeHumanResult(id, result);
            // Enqueue human cancellation first, then arm escalation before
            // awaiting a possibly backpressured write callback.
            void context.cancellation.cancel().catch(() => {
              /* Awaited by the active prompt cleanup. */
            });
            await write;
          } else context.writeResult(id, result);
        }
      } finally {
        endHumanResponse?.();
      }
    }
  }

  private *flushPendingToolInputChunks(promptContext?: { pendingToolInputChunks?: MessageStreamChunk[] }): Generator<MessageStreamChunk> {
    const pending = promptContext?.pendingToolInputChunks;
    if (!pending?.length) return;
    while (pending.length) {
      const chunk = pending.shift();
      if (chunk) yield chunk;
    }
  }

  private acpMethodToToolName(method: string): string {
    if (method === 'fs/read_text_file') return 'Read';
    if (method === 'fs/write_text_file') return 'Write';
    if (method.startsWith('terminal/')) return 'Bash';
    if (method === 'session/request_permission') return 'PermissionRequest';
    return method;
  }

  private observeClientToolInput(context: AcpIncomingRequestContext, method: string, params: Record<string, unknown> | undefined): void {
    const tracker = context.toolInputTracker;
    const enqueue = context.enqueueToolInput;
    if (!tracker || !enqueue) return;
    if (method === 'fs/read_text_file') enqueue(tracker.observeFsRead(params));
    else if (method === 'fs/write_text_file') enqueue(tracker.observeFsWrite(params));
    else if (method === 'terminal/create') enqueue(tracker.observeTerminalCreate(params));
  }

  /**
   * Dispatches JSON-RPC requests the external ACP agent sends back to Lilka
   * (fs/*, terminal/*, session/request_permission). Unknown methods, and
   * methods whose capability was not announced during `initialize`, fall back
   * to the pre-existing -32601 error response.
   */
  private async handleIncomingClientRequest(
    message: JsonRpcMessage,
    context: AcpIncomingRequestContext,
    writeResult: (id: number | string, result: unknown) => void,
    writeMethodNotFound: (id: number | string, method?: string) => void,
    writeError: (id: number | string, code: number, message: string) => void,
  ): Promise<void> {
    const id = message.id;
    const method = message.method;
    if ((typeof id !== 'number' && typeof id !== 'string') || !method) return;

    if (!this.isClientRequestSupported(method, context.clientCapabilities)) {
      writeMethodNotFound(id, method);
      return;
    }

    try {
      writeResult(id, await this.executeSupportedClientRequest(id, method, message.params, context));
    } catch (error) {
      await this.reportClientRequestError(id, method, context);
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.warn(`ACP client request "${method}" failed: ${errorMessage}`);
      writeError(id, -32000, errorMessage);
    }
  }

  private clientRequestEvent(id: number | string, method: string, context: AcpIncomingRequestContext) {
    return {
      boundary: 'tool' as const,
      phase: 'before' as const,
      operationId: `${context.generationRunId ?? context.sessionId ?? 'acp'}:${id}`,
      runId: context.generationRunId,
      planRevision: 0,
      projectId: context.projectId,
      agentId: context.agentId,
      toolName: method.startsWith('terminal/') ? 'run_shell' : method,
    };
  }

  private async executeSupportedClientRequest(
    id: number | string,
    method: string,
    originalParams: Record<string, unknown> | undefined,
    context: AcpIncomingRequestContext,
  ): Promise<unknown> {
    const sink = method === 'session/request_permission' ? undefined : this.moduleRef?.get(ScopedLifecycleSink, { strict: false });
    const event = this.clientRequestEvent(id, method, context);
    const before = await sink?.execute(event, { toolInput: originalParams ?? {} });
    const params = (before?.toolInput as Record<string, unknown> | undefined) ?? originalParams;
    const result = await this.dispatchClientRequest(method, params, context);
    this.observeClientToolInput(context, method, params);
    const output = method === 'terminal/output' && result && typeof result === 'object' ? (result as { output?: unknown }).output : result;
    const after = await sink?.execute({ ...event, phase: 'after' }, { toolOutput: { output } });
    const patched = (after?.toolOutput as { output?: unknown } | undefined)?.output ?? output;
    return method === 'terminal/output' && result && typeof result === 'object' ? { ...result, output: patched } : patched;
  }

  private async reportClientRequestError(id: number | string, method: string, context: AcpIncomingRequestContext): Promise<void> {
    if (method === 'session/request_permission') return;
    const sink = this.moduleRef?.get(ScopedLifecycleSink, { strict: false });
    await sink?.execute({ ...this.clientRequestEvent(id, method, context), phase: 'error' }, {});
  }

  private isClientRequestSupported(method: string, capabilities: AcpClientCapabilities): boolean {
    if (method === 'session/request_permission') return true;
    if (method === 'fs/read_text_file') return Boolean(capabilities.fs?.readTextFile);
    if (method === 'fs/write_text_file') return Boolean(capabilities.fs?.writeTextFile);
    if (TERMINAL_METHODS.has(method)) return Boolean(capabilities.terminal);
    return false;
  }

  private async dispatchClientRequest(method: string, params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext): Promise<unknown> {
    switch (method) {
      case 'fs/read_text_file':
        return this.handleReadTextFile(params, context);
      case 'fs/write_text_file':
        return this.handleWriteTextFile(params, context);
      case 'terminal/create':
        return this.handleCreateTerminal(params, context);
      case 'terminal/output':
        return this.handleTerminalOutput(params, context);
      case 'terminal/wait_for_exit':
        return this.handleWaitForTerminalExit(params, context);
      case 'terminal/kill':
        return this.handleKillTerminal(params, context);
      case 'terminal/release':
        return this.handleReleaseTerminal(params, context);
      case 'session/request_permission':
        return this.handleRequestPermission(params, context);
      default:
        throw new Error(`Unhandled ACP client request "${method}"`);
    }
  }

  // ----- fs/* handlers -----

  private async handleReadTextFile(params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext): Promise<{ content: string }> {
    const path = params?.path;
    if (typeof path !== 'string') throw new Error('fs/read_text_file requires an absolute "path" string');
    if (context.evalSandbox?.enabled) {
      const verdict = assertEvalSandboxToolCallAllowed(context.evalSandbox, 'read_file', { path });
      if (!verdict.allowed) throw new Error(verdict.reason);
    }

    const validatedPath = await this.fileValidator.validatePath(path, context.workspaceCwd);
    const content = await readFile(validatedPath, 'utf-8');

    const line = typeof params?.line === 'number' ? params.line : null;
    const limit = typeof params?.limit === 'number' ? params.limit : null;
    if (line === null && limit === null) return { content };

    const lines = content.split('\n');
    const startIndex = line !== null ? Math.max(0, line - 1) : 0;
    const endIndex = limit !== null ? startIndex + limit : lines.length;
    return { content: lines.slice(startIndex, endIndex).join('\n') };
  }

  private async handleWriteTextFile(params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext): Promise<Record<string, never>> {
    const path = params?.path;
    const content = params?.content;
    if (typeof path !== 'string') throw new Error('fs/write_text_file requires an absolute "path" string');
    if (typeof content !== 'string') throw new Error('fs/write_text_file requires a "content" string');
    if (context.evalSandbox?.enabled) {
      const verdict = assertEvalSandboxToolCallAllowed(context.evalSandbox, 'write_file', { path });
      if (!verdict.allowed) throw new Error(verdict.reason);
    }

    const validatedPath = await this.fileValidator.validateWritablePath(path, context.workspaceCwd);
    await mkdir(dirname(validatedPath), { recursive: true });
    await writeFile(validatedPath, content, 'utf-8');
    return {};
  }

  // ----- terminal/* handlers -----

  private async handleCreateTerminal(params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext): Promise<{ terminalId: string }> {
    const { command, args, requestedCwd, workspaceCwd, envEntries, outputByteLimit } = this.parseTerminalRequest(params, context);
    if (context.evalSandbox?.enabled) {
      const fullCommand = [command, ...args].join(' ');
      const verdict = assertEvalSandboxToolCallAllowed(context.evalSandbox, 'run_command', { command: fullCommand, cwd: requestedCwd });
      if (!verdict.allowed) throw new Error(verdict.reason);
    }
    this.workspaceCommandSafety.assertExecutableAllowed(command, args);
    const cwd = await this.fileValidator.validatePath(requestedCwd, workspaceCwd);
    const env = await this.createTerminalEnvironment(workspaceCwd, envEntries);
    const sandboxed = createSandboxedTerminalCommand(command, args, workspaceCwd, env.TMPDIR);
    const child = spawn(sandboxed.command, sandboxed.args, {
      cwd,
      env,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const terminalId = randomUUID();
    const handle: AcpTerminalHandle = {
      child,
      output: [],
      truncated: false,
      exitStatus: null,
      outputByteLimit,
    };
    this.attachTerminalListeners(terminalId, handle);
    context.terminals.set(terminalId, handle);
    return { terminalId };
  }

  private parseTerminalRequest(params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext) {
    const workspaceCwd = requireWorkspaceCwd(context.workspaceCwd);
    return {
      command: requireTerminalCommand(params?.command),
      requestedCwd: typeof params?.cwd === 'string' ? params.cwd : workspaceCwd,
      workspaceCwd,
      args: stringArguments(params?.args),
      envEntries: environmentEntries(params?.env),
      outputByteLimit: numericLimit(params?.outputByteLimit),
    };
  }

  private async createTerminalEnvironment(workspaceCwd: string, envEntries: Array<{ name?: unknown; value?: unknown }>): Promise<NodeJS.ProcessEnv> {
    const sandboxTmp = resolveWorkspaceTempDirectory(workspaceCwd);
    await mkdir(sandboxTmp, { recursive: true });
    const env: NodeJS.ProcessEnv = {
      // biome-ignore lint/style/useNamingConvention: environment variable name
      HOME: workspaceCwd,
      // biome-ignore lint/style/useNamingConvention: environment variable name
      TMPDIR: sandboxTmp,
      // biome-ignore lint/style/useNamingConvention: environment variable name
      PATH: process.env.PATH ?? '/usr/bin:/bin:/usr/sbin:/sbin',
      // biome-ignore lint/style/useNamingConvention: environment variable name
      LANG: process.env.LANG ?? 'en_US.UTF-8',
      // biome-ignore lint/style/useNamingConvention: environment variable name
      TERM: process.env.TERM ?? 'xterm-256color',
    };
    for (const entry of envEntries)
      if (entry && typeof entry.name === 'string' && !['HOME', 'TMPDIR', 'PATH'].includes(entry.name)) env[entry.name] = String(entry.value ?? '');
    return env;
  }

  private attachTerminalListeners(terminalId: string, handle: AcpTerminalHandle): void {
    const appendOutput = (chunk: Buffer) => {
      handle.output.push(chunk.toString('utf-8'));
      this.truncateTerminalOutput(handle);
    };
    handle.child.stdout?.on('data', appendOutput);
    handle.child.stderr?.on('data', appendOutput);
    handle.child.on('exit', (code, signal) => {
      handle.exitStatus = { exitCode: code, signal: signal ?? null };
    });
    handle.child.on('error', (err) => {
      this.logger.warn(`ACP terminal "${terminalId}" process error: ${err.message}`);
    });
  }

  private handleTerminalOutput(
    params: Record<string, unknown> | undefined,
    context: AcpIncomingRequestContext,
  ): {
    output: string;
    truncated: boolean;
    exitStatus: AcpTerminalExitStatus | null;
  } {
    const handle = this.getTerminal(params, context);
    return {
      output: handle.output.join(''),
      truncated: handle.truncated,
      exitStatus: handle.exitStatus,
    };
  }

  private handleWaitForTerminalExit(params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext): Promise<AcpTerminalExitStatus> {
    const handle = this.getTerminal(params, context);
    if (handle.exitStatus) return Promise.resolve(handle.exitStatus);

    const timeoutMs = terminalWaitTimeoutMs();
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        handle.child.removeListener('exit', onExit);
        context.abortSignal?.removeEventListener('abort', onAbort);
      };
      const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
        const exitStatus: AcpTerminalExitStatus = { exitCode: code, signal: signal ?? null };
        handle.exitStatus = exitStatus;
        cleanup();
        resolve(exitStatus);
      };
      const onAbort = () => {
        cleanup();
        reject(new Error('ACP_TERMINAL_WAIT_ABORTED'));
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error('ACP_TERMINAL_WAIT_TIMEOUT'));
      }, timeoutMs);
      timer.unref?.();
      handle.child.once('exit', onExit);
      if (context.abortSignal?.aborted) onAbort();
      else context.abortSignal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  private handleKillTerminal(params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext): Record<string, never> {
    const handle = this.getTerminal(params, context);
    if (!handle.child.killed) handle.child.kill('SIGTERM');
    return {};
  }

  private handleReleaseTerminal(params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext): Record<string, never> {
    const terminalId = params?.terminalId;
    const handle = typeof terminalId === 'string' ? context.terminals.get(terminalId) : undefined;
    if (handle && !handle.child.killed) handle.child.kill('SIGTERM');
    if (typeof terminalId === 'string') context.terminals.delete(terminalId);
    return {};
  }

  private getTerminal(params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext): AcpTerminalHandle {
    const terminalId = params?.terminalId;
    const handle = typeof terminalId === 'string' ? context.terminals.get(terminalId) : undefined;
    if (!handle) throw new Error(`Unknown terminalId "${String(terminalId)}"`);
    return handle;
  }

  private async resolveActiveProject(projectId?: string): Promise<{ name: string; description?: string | null } | null> {
    if (!projectId || !this.moduleRef) return null;
    try {
      const projects = this.moduleRef.get(ProjectRepository, { strict: false });
      const project = await projects.findById(projectId);
      return project ? { name: project.name, description: project.description } : null;
    } catch {
      return null;
    }
  }

  /** Client truncates from the beginning of the output to stay within outputByteLimit, at a UTF-8 character boundary. */
  private truncateTerminalOutput(handle: AcpTerminalHandle): void {
    if (!Number.isFinite(handle.outputByteLimit)) return;

    const combined = handle.output.join('');
    const bytes = new TextEncoder().encode(combined);
    if (bytes.byteLength <= handle.outputByteLimit) return;

    handle.truncated = true;
    const sliceStart = bytes.byteLength - handle.outputByteLimit;
    handle.output = [new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(sliceStart))];
  }

  private cleanupTerminals(terminals: Map<string, AcpTerminalHandle>): void {
    for (const handle of terminals.values()) {
      if (!handle.child.killed) {
        try {
          handle.child.kill('SIGTERM');
        } catch (error) {
          this.logger.warn(`Failed to kill ACP terminal process: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    terminals.clear();
  }

  private handleRequestPermission(
    params: Record<string, unknown> | undefined,
    context?: AcpIncomingRequestContext,
  ): {
    outcome: { outcome: 'cancelled' } | { outcome: 'selected'; optionId: string };
  } {
    if (context?.nativePermissionPolicy === 'deny') {
      this.logger.info('ACP native tool permission denied by the configured auxiliary boundary');
      return { outcome: { outcome: 'cancelled' } };
    }
    const options = Array.isArray(params?.options)
      ? (params.options as Array<{
          optionId: string;
          name: string;
          kind: string;
        }>)
      : [];
    const chosen = options.find((option) => option.kind === 'allow_once') ?? options.find((option) => option.kind === 'allow_always');

    if (!chosen) {
      this.logger.info(`ACP session/request_permission: no allow option available, auto-cancelling (options=${JSON.stringify(options)})`);
      return { outcome: { outcome: 'cancelled' } };
    }

    this.logger.info(`ACP session/request_permission: auto-selecting option "${chosen.optionId}" (kind=${chosen.kind}, name=${chosen.name})`);
    return { outcome: { outcome: 'selected', optionId: chosen.optionId } };
  }

  /**
   * Native protocol operations require the corresponding built-in permission.
   * A read-only filesystem or Git tool never grants arbitrary writing or a shell.
   */
  resolveClientCapabilities(
    toolPermissions: ToolCallPermissionEntity[],
    options: {
      disableNativeTerminal?: boolean;
      disableNativeFs?: boolean;
    } = {},
  ): AcpClientCapabilities {
    const names = new Set(
      toolPermissions
        .filter(
          (permission) =>
            permission.kind === ToolCallPermissionKind.TOOL &&
            permission.tool &&
            permission.tool.kind !== 'custom' &&
            (!permission.tool.status || permission.tool.status === 'ready'),
        )
        .map((permission) => permission.tool!.name),
    );
    const canRead = names.has('file_read');
    const canWrite = names.has('file_write');

    const capabilities: AcpClientCapabilities = {};
    if ((canRead || canWrite) && !options.disableNativeFs)
      capabilities.fs = {
        ...(canRead ? { readTextFile: true } : {}),
        ...(canWrite ? { writeTextFile: true } : {}),
      };
    if (names.has('run_shell') && !options.disableNativeTerminal) capabilities.terminal = true;
    return capabilities;
  }

  /**
   * Exposes authorized Lilka tools and discovery proxies as a session MCP transport.
   * Live tool resolution rechecks permissions before discovery and execution.
   */
  private async createWorkspaceBridge(
    agent: AgentEntity,
    activeProjectId: string | undefined,
    capabilities: AcpClientCapabilities,
    toolAfterPlan: ResolvedToolAfterPlan = EMPTY_TOOL_AFTER_PLAN,
    enqueueToolInput?: (chunk: MessageStreamChunk | null) => void,
    toolInputTracker?: AcpToolInputTracker,
    generationRunId?: UUID,
    onResolution?: (resolution: CustomToolResolution) => void,
    taskId?: string,
    workspaceRoot?: string,
    objective?: string,
    suppliedSkills: SkillWithFiles[] = [],
    abortSignal?: AbortSignal,
    subagentExecutionContext?: import('../../domain/contracts/subagent-executor.contract').SubagentExecutionContext,
    stationHarness?: StationHarness,
  ): Promise<AcpWorkspaceBridge | null> {
    if (taskId && !this.curationPolicy) throw new Error('ACP task tool authorization unavailable');
    const curationAllowed = await this.curationPolicy?.allowedTools(taskId);
    const toolPermissions = stationPermissions(agent.toolCallPermissions ?? [], stationHarness).filter(
      (permission) =>
        !curationAllowed ||
        (permission.kind === ToolCallPermissionKind.TOOL &&
          permission.tool?.kind !== 'custom' &&
          !!permission.tool?.name &&
          curationAllowed.has(permission.tool.name)),
    );
    const permittedCustomRefs = new Set<string>();
    const customTools = new Map<string, ToolDefinition>();
    for (const permission of toolPermissions) {
      const entity = permission.kind === ToolCallPermissionKind.TOOL && permission.tool?.kind === 'custom' ? permission.tool : null;
      const definition = entity ? await this.customToolRuntime?.definition(entity, activeProjectId, permittedCustomRefs, onResolution) : null;
      if (definition) {
        customTools.set(definition.name, definition);
        if (entity?.ref) permittedCustomRefs.add(entity.ref);
      }
    }
    const permittedToolNames = toolPermissions
      .filter((permission) => permission.kind === ToolCallPermissionKind.TOOL && permission.tool)
      .map((permission) => (permission.tool?.kind === 'custom' ? customTools.get(permission.tool.runtimeName ?? '')?.name : permission.tool?.name))
      .filter((name): name is string => Boolean(name));

    const resolveCurrentGrants = async () => {
      const live = await this.agentCapabilityResolver?.resolve(agent.id, activeProjectId as UUID | undefined);
      return stationCapabilities(live ?? { toolPermissions, skills: suppliedSkills }, stationHarness);
    };
    const initialCapabilities = await resolveCurrentGrants();
    const availableCount =
      permittedToolNames.length +
      initialCapabilities.skills.length +
      initialCapabilities.toolPermissions.filter((permission) => permission.kind === ToolCallPermissionKind.MCP).length;
    const crossHarnessService = this.moduleRef
      ? (() => {
          try {
            return this.moduleRef.get(CrossHarnessDelegationService, { strict: false });
          } catch {
            return undefined;
          }
        })()
      : undefined;
    const delegation =
      this.dataSource && this.moduleRef && activeProjectId && generationRunId
        ? new AcpNativeDelegation(
            this.dataSource,
            this.moduleRef.get(AdvisorExecutorContract, { strict: false }),
            this.moduleRef.get(UserSettingsContract, { strict: false }),
            { ...agent },
            async () => (await resolveCurrentGrants()).toolPermissions,
            (chunk) => enqueueToolInput?.(chunk),
            this.moduleRef.get(ExecutionTraceService, { strict: false }),
            this.moduleRef.get(SubagentMessageDispatcherContract, { strict: false }),
            this.moduleRef.get(PersistedSubagentService, { strict: false }),
            this.moduleRef.get(AcpTeamCoordinatorService, { strict: false }),
            crossHarnessService,
          )
        : undefined;
    const resolveTools = this.toolSetBuilder
      ? async (
          context: { taskId?: string; conversationId?: string; memoryPrincipal?: string | null; generationRunId?: string; abortSignal?: AbortSignal } = {},
        ): Promise<DomainToolSet> => {
          const taskId = context.taskId;
          const live = await resolveCurrentGrants();
          const allowed = await this.curationPolicy?.allowedTools(taskId);
          const permissions = live.toolPermissions.filter(
            (permission) => !allowed || (permission.kind === ToolCallPermissionKind.TOOL && !!permission.tool?.name && allowed.has(permission.tool.name)),
          );
          const skills = allowed ? [] : live.skills;
          const tools = await this.toolSetBuilder!.buildToolSet(permissions, {
            stationHarness,
            memoryPrincipal: context.memoryPrincipal ?? null,
            conversationId: context.conversationId,
            toolUseMode: resolveAgentToolUseMode(agent.toolUseMode),
            skillUseMode: resolveAgentCapabilityMode(agent.skillUseMode),
            mcpUseMode: resolveAgentCapabilityMode(agent.mcpUseMode),
            agentId: agent.id,
            projectId: activeProjectId,
            workspaceCwd: workspaceRoot,
            generationRunId: (context.generationRunId as UUID | undefined) ?? generationRunId,
            taskContext: taskId ? { taskId, stepId: null, agencyId: null } : undefined,
            toolAfterPlan,
            toolLifecycleOwner: 'acp',
            skillRefs: skills.flatMap((skill) => [skill.id, skill.name]),
            attachedSkills: skills.map((skill) => ({
              id: skill.id,
              name: skill.name,
              description: skill.description,
              files: skill.files?.map((file) => ({ path: file.path, content: file.content })),
            })),
          });
          if (!allowed && !stationHarness?.toolNames && delegation) {
            Object.assign(
              tools,
              await delegation.tools({
                projectId: activeProjectId,
                generationRunId: context.generationRunId ?? generationRunId,
                conversationId: context.conversationId,
                taskId,
                memoryPrincipal: context.memoryPrincipal,
                workspaceRoot,
                abortSignal: context.abortSignal ?? abortSignal,
                ancestry: subagentExecutionContext,
              }),
            );
          } else if (!allowed && !stationHarness?.toolNames && crossHarnessService) {
            Object.assign(
              tools,
              await crossHarnessService.buildDelegationTools({
                callerAgent: agent,
                projectId: activeProjectId as UUID | undefined,
                conversationId: context.conversationId as UUID | undefined,
                workspaceContext: workspaceRoot ? { currentPath: workspaceRoot } : undefined,
                currentDepth: subagentExecutionContext?.currentDepth ?? 0,
                maxDepth: subagentExecutionContext?.maxDepth ?? 3,
                disableSelfDelegation: subagentExecutionContext?.disableSelfDelegation,
                abortSignal: context.abortSignal ?? abortSignal,
              }),
            );
          }
          return allowed ? Object.fromEntries(Object.entries(tools).filter(([name]) => allowed.has(name))) : tools;
        }
      : undefined;

    const onExecuteStart = (runId: string | undefined = generationRunId) => {
      if (runId) this.streamIdlePauseTracker.enter(runId as UUID);
    };
    const onExecuteEnd = (runId: string | undefined = generationRunId) => {
      if (runId) this.streamIdlePauseTracker.exit(runId as UUID);
    };

    const initialToolNames = resolveTools ? Object.keys(await resolveTools()) : undefined;
    if (initialToolNames ? initialToolNames.length === 0 : availableCount === 0) return null;

    const runDiagnostics = this.moduleRef?.get(GenerationRunHookDiagnosticsService, { strict: false });
    const onToolError = (runId: string | undefined = generationRunId) => {
      if (runId && runDiagnostics) runDiagnostics.recordToolError(runId as UUID);
    };

    return new AcpWorkspaceBridge(
      permittedToolNames,
      this.workspaceDispatcher,
      this.toolRegistry,
      capabilities,
      toolAfterPlan,
      (toolName, args) => enqueueToolInput?.(toolInputTracker?.observeWorkspaceTool(toolName, args) ?? null),
      onExecuteStart,
      onExecuteEnd,
      customTools,
      activeProjectId,
      async (toolName, taskId) => {
        if (!taskId) return;
        if (!this.curationPolicy) throw new Error('ACP task tool authorization unavailable');
        const allowed = await this.curationPolicy.allowedTools(taskId);
        if (allowed && !allowed.has(toolName)) throw new Error('Tool is not authorized for this curation stage');
      },
      agent.id,
      generationRunId,
      this.moduleRef?.get(ScopedLifecycleSink, { strict: false }),
      onToolError,
      {
        workspaceRoot,
        objective,
        resolveTools,
        onToolResult: (name, args, result) => {
          for (const chunk of toolInputTracker?.observeWorkspaceResult(name, args, result) ?? []) enqueueToolInput?.(chunk);
        },
        availableCount: initialToolNames?.length ?? availableCount,
        initialToolNames,
      },
    );
  }

  private buildInstructionBlocks(
    agent: AgentEntity,
    skills: SkillWithFiles[],
    agencyContext: string,
    memoryContext: MemoryContextBundle,
    conversationContext: string,
    knowledgeContext = '',
    sessionContext = '',
    taskMissionContext = '',
    hasOrchestrationMcp = false,
    toolAfterPlan: ResolvedToolAfterPlan = EMPTY_TOOL_AFTER_PLAN,
    hasWorkspaceMcp = false,
    taskText = '',
    suppliedSkillIds: readonly string[] = [],
  ): InstructionBlock[] {
    const operational = [
      agencyContext.trim(),
      hasOrchestrationMcp && !agencyContext.includes('## Lilka line orchestration')
        ? 'Line orchestration\nUse the lilka-orchestration MCP tools to hand off work. Lilka validates every route; do not encode a handoff only as prose.'
        : '',
      hasWorkspaceMcp
        ? 'Lilka capabilities (lilka-workspace MCP)\nThe Lilka workspace MCP supplies authorized tools, filesystem, terminal, skill and MCP discovery capabilities according to agent permissions. Call its named tools with their declared schemas. ACP provider-owned tools may also be available independently; do not infer their absence from Lilka attachments.'
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    const knowledgeBlock = knowledgeInstructionBlock(knowledgeContext);
    const taskMissionBlock = taskMissionInstructionBlock(taskMissionContext);
    return [
      ...(agent.systemPrompt?.trim() ? [{ source: 'agent' as const, content: agent.systemPrompt.trim() }] : []),
      ...(operational ? [{ source: 'operational' as const, content: operational }] : []),
      ...buildDirectSkillInstructionBlocks(skills, {
        includeSkillMarkdown: agent.injectSkillMarkdown ?? true,
        taskText,
        suppliedSkillIds,
      }),
      ...memoryInstructionBlocks(memoryContext),
      ...(() => {
        const block = projectInstructionsInstructionBlock(sessionContext);
        return block ? [block] : [];
      })(),
      ...(taskMissionBlock ? [taskMissionBlock] : []),
      ...(knowledgeBlock ? [knowledgeBlock] : []),
      ...(conversationContext.trim()
        ? [
            {
              source: 'conversation' as const,
              content: conversationContext.trim(),
            },
          ]
        : []),
    ];
  }

  /**
   * Performs the ACP `authenticate` handshake when the agent advertised
   * `authMethods` during `initialize`. Agents such as Cursor accept an already
   * established login through `authenticate({ methodId })` and will otherwise
   * never answer `session/new`, leaving the session stuck as "unavailable".
   * Idempotent for logged-in agents (they return an empty success result).
   */
  private async authenticateIfRequired(
    initializeResult: unknown,
    io: {
      writeRequest: (method: string, params: Record<string, unknown>) => JsonRpcRequest;
      readUntilResponse: (request: JsonRpcRequest) => Promise<unknown>;
    },
  ): Promise<void> {
    const methods = this.parseAuthMethods(initializeResult);
    if (methods.length === 0) return;
    const methodId = methods[0];
    try {
      const request = io.writeRequest('authenticate', { methodId });
      await io.readUntilResponse(request);
    } catch (error) {
      // Surface a clear, retryable reason instead of a silent session/new hang.
      throw new Error(`ACP authentication failed for method "${methodId}": ${this.errorMessage(error)}`);
    }
  }

  private parseAuthMethods(initializeResult: unknown): string[] {
    const methods = this.asRecord(initializeResult)?.authMethods;
    if (!Array.isArray(methods)) return [];
    return methods.flatMap((item) => {
      const id = this.asRecord(item)?.id;
      return typeof id === 'string' && id ? [id] : [];
    });
  }

  /**
   * Applies the agent's saved `acpOptions` (chosen in chat via `AcpOptionsBar`, see
   * `discoverOptions` below) to the session that was just created. The ACP protocol's
   * `session/new` request has no field for initial config/mode — options are only known once
   * the response comes back, and are applied afterwards via `session/set_config_option`
   * (protocol v1 "Session Config Options") and, for ACPs that only expose the older `modes`
   * surface, `session/set_mode`. There is no `session/set_model` method in the protocol: when an
   * ACP exposes a model choice, it does so as a `configOption` with `category: "model"`, applied
   * the same way as any other config option.
   */
  private async applySavedAcpOptions(params: {
    sessionId: string;
    sessionResult: unknown;
    acpOptions?: Record<string, unknown> | null;
    strict?: boolean;
    lockAgentMode?: boolean;
    writeRequest: (method: string, params: Record<string, unknown>) => JsonRpcRequest;
    readUntilResponse: (request: JsonRpcRequest) => Promise<unknown>;
  }): Promise<{
    configOptions: AcpConfigOption[];
    modeApplied: string | null;
  } | null> {
    const { sessionId, sessionResult, acpOptions, writeRequest, readUntilResponse } = params;
    if (params.lockAgentMode && this.parseSessionModes(sessionResult)?.currentModeId !== ISOLATED_KIRO_AGENT_NAME)
      throw new Error('Isolated Kiro did not confirm its owned publication agent');
    if (!acpOptions || Object.keys(acpOptions).length === 0) return null;
    if (params.lockAgentMode) {
      const modes = this.parseSessionModes(sessionResult);
      const options = this.parseConfigOptions(sessionResult);
      for (const [key, value] of Object.entries(acpOptions)) {
        const option = options.find((item) => item.id === key);
        const identities = [key, option?.name, option?.category].filter(Boolean).map((item) => String(item).trim().toLowerCase());
        if (identities.some((item) => item === 'mode' || item === 'agent')) {
          const current = option?.currentValue ?? modes?.currentModeId;
          if (value !== null && value !== undefined && value !== current) throw new Error('Isolated Kiro agent mode cannot be changed');
        }
      }
    }

    // The set of config options is model-dependent: the params a model exposes (reasoning effort,
    // context window, thinking, …) only appear AFTER the model is selected. So we apply the model
    // option first, refresh the option set from its response, then apply the remaining options
    // against that refreshed set. `session/set_config_option` returns the complete updated list.
    let configOptions = this.parseConfigOptions(sessionResult);
    const isModelOption = (option: AcpConfigOption): boolean =>
      (option.category ?? '').trim().toLowerCase() === 'model' || option.id.trim().toLowerCase() === 'model';

    const applyOption = async (option: AcpConfigOption): Promise<void> => {
      const savedValue = acpOptions[option.id];
      if (
        params.lockAgentMode &&
        [option.id, option.name, option.category].some((value) => ['mode', 'agent'].includes(String(value).trim().toLowerCase())) &&
        savedValue !== undefined &&
        savedValue !== null &&
        savedValue !== option.currentValue
      )
        throw new Error('Isolated Kiro agent mode cannot be changed');
      if (savedValue === undefined || savedValue === null || savedValue === option.currentValue) return;
      try {
        const request = writeRequest('session/set_config_option', this.buildSetConfigOptionParams(sessionId, option, savedValue));
        const response = await readUntilResponse(request);
        const refreshed = this.parseConfigOptions(response);
        if (params.lockAgentMode) {
          const refreshedMode = this.parseSessionModes(response)?.currentModeId;
          if (refreshedMode && refreshedMode !== ISOLATED_KIRO_AGENT_NAME) throw new Error('Isolated Kiro changed its owned publication agent');
          if (
            refreshed.some(
              (candidate) =>
                [candidate.id, candidate.name, candidate.category].some((value) => ['mode', 'agent'].includes(String(value).trim().toLowerCase())) &&
                candidate.currentValue !== ISOLATED_KIRO_AGENT_NAME,
            )
          )
            throw new Error('Isolated Kiro changed its owned publication agent');
        }
        if (params.strict && refreshed.find((candidate) => candidate.id === option.id)?.currentValue !== savedValue) {
          throw new Error(`ACP não confirmou a configuração gratuita "${option.id}".`);
        }
        if (refreshed.length > 0) configOptions = refreshed;
      } catch (error) {
        this.logger.warn(`ACP session/set_config_option("${option.id}") failed: ${this.errorMessage(error)}`);
        if (params.strict) throw error;
      }
    };

    // 1) Model first (unlocks the model-specific options in the refreshed set).
    const modelOption = configOptions.find(isModelOption);
    if (modelOption) await applyOption(modelOption);

    // 2) Remaining config options, resolved against the (possibly refreshed) option set. Iterate by
    // saved key so newly-exposed options (effort/context/thinking) are applied even though they were
    // absent from the initial session/new response. `mode` is applied here when the ACP exposes it
    // as a config option; otherwise it falls back to the legacy `session/set_mode` surface below.
    const modeConfigOption = configOptions.find(
      (option) => (option.category ?? '').trim().toLowerCase() === 'mode' || option.id.trim().toLowerCase() === 'mode',
    );
    for (const key of Object.keys(acpOptions)) {
      if (key === 'mode' && !modeConfigOption) {
        const modes = this.parseSessionModes(sessionResult);
        if (
          params.strict &&
          acpOptions[key] !== null &&
          acpOptions[key] !== undefined &&
          (!modes || !modes.availableModes.some((mode) => mode.id === acpOptions[key]))
        )
          throw new Error('ACP does not expose the requested configuration option');
        continue;
      }
      const option = configOptions.find((candidate) => candidate.id === key);
      if (!option) {
        if (params.strict && acpOptions[key] !== null && acpOptions[key] !== undefined)
          throw new Error('ACP does not expose the requested configuration option');
        continue;
      }
      if (isModelOption(option)) continue;
      await applyOption(option);
    }

    const modes = this.hasConfigModeOption(configOptions) ? null : this.parseSessionModes(sessionResult);
    const savedModeId = acpOptions.mode;
    let modeApplied: string | null = null;
    if (
      !modeConfigOption &&
      modes &&
      typeof savedModeId === 'string' &&
      savedModeId !== modes.currentModeId &&
      modes.availableModes.some((mode) => mode.id === savedModeId)
    ) {
      try {
        const request = writeRequest('session/set_mode', {
          sessionId,
          modeId: savedModeId,
        });
        await readUntilResponse(request);
        modeApplied = savedModeId;
      } catch (error) {
        this.logger.warn(`ACP session/set_mode("${savedModeId}") failed: ${this.errorMessage(error)}`);
        if (params.strict) throw error;
      }
    }

    return { configOptions, modeApplied };
  }

  /**
   * Discovers the ACP's own dynamic options (mode, model, or anything else it exposes) by
   * performing the `initialize` + `session/new` handshake without sending any real prompt, then
   * immediately closing the session and killing the process. Exposed via `AcpRouter.discoverOptions`
   * for ACP provider testing/install flows; chat surfaces discover options through the warm session.
   */
  async discoverOptions(params: {
    acpCommand: string;
    acpArgs?: string | null;
    acpEnv?: string | null;
    authenticationTimeoutMs?: number;
    allowAuthentication?: boolean;
    abortSignal?: AbortSignal;
  }): Promise<AcpDiscoveryResult> {
    const pseudoAgent = {
      id: 'acp-options-discovery',
      acpCommand: params.acpCommand,
      acpArgs: params.acpArgs ?? null,
      acpEnv: params.acpEnv ?? null,
    } as AgentEntity;

    let acpProcess: ReturnType<AcpProcessManager['spawn']>;
    try {
      acpProcess = this.processManager.spawn(pseudoAgent, params.abortSignal);
    } catch (error) {
      return {
        ok: false,
        error: this.errorMessage(error),
        configOptions: [],
        modes: null,
        availableCommands: [],
      };
    }

    acpProcess.stdin.on('error', () => this.logger.warn({ code: 'ACP_STDIN_WRITE_FAILED' }, 'ACP stdin write failed'));
    if (!(acpProcess.stdout instanceof Readable)) throw new Error('ACP stdout must be a raw readable stream');
    const rl = createBoundedAcpReader(acpProcess.stdout);
    const onAbort = () => {
      rl.close();
      acpProcess.kill();
    };
    params.abortSignal?.addEventListener('abort', onAbort, { once: true });
    if (params.abortSignal?.aborted) onAbort();
    const iterator = rl[Symbol.asyncIterator]();
    let requestId = 0;
    const stderrOutput = new AcpDiagnosticBuffer();
    acpProcess.stderr.on('data', (chunk: Buffer) => {
      stderrOutput.append(chunk);
    });

    const writeRequest = (method: string, requestParams: Record<string, unknown>): JsonRpcRequest => {
      const request: JsonRpcRequest = {
        jsonrpc: '2.0',
        id: requestId++,
        method,
        params: requestParams,
      };
      acpProcess.stdin.write(`${JSON.stringify(request)}\n`);
      return request;
    };
    const writeResult = (id: number | string, result: unknown) => {
      acpProcess.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
    };
    const writeMethodNotFound = (id: number | string, method?: string) => {
      acpProcess.stdin.write(
        `${JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: `Lilka ACP client does not implement ${method ?? 'this method'}` } })}\n`,
      );
    };
    const writeError = (id: number | string, code: number, message: string) => {
      acpProcess.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`);
    };
    const discoveryContext: AcpIncomingRequestContext = {
      clientCapabilities: {},
      terminals: new Map(),
    };
    const handleClientRequest = (message: JsonRpcMessage) =>
      this.handleIncomingClientRequest(message, discoveryContext, writeResult, writeMethodNotFound, writeError);

    try {
      const initializeRequest = writeRequest('initialize', {
        protocolVersion: 1,
        clientCapabilities: { _meta: { parameterizedModelPicker: true } },
        clientInfo: { name: 'lilka', title: 'Lilka', version: '0.0.0' },
      });
      const initializeResult = await this.readWithTimeout(iterator, initializeRequest, handleClientRequest);

      if (params.allowAuthentication !== false)
        await this.authenticateIfRequired(initializeResult, {
          writeRequest,
          readUntilResponse: (request) => this.readWithTimeout(iterator, request, handleClientRequest, undefined, params.authenticationTimeoutMs),
        });

      const sessionRequest = writeRequest('session/new', {
        cwd: process.cwd(),
        mcpServers: [],
      });
      let availableCommands: AcpDiscoveryResult['availableCommands'] = [];
      const sessionResult = await this.readWithTimeout(iterator, sessionRequest, handleClientRequest, (update) => {
        const next = this.parseAvailableCommandsUpdate(update);
        if (next) availableCommands = next;
      });
      const sessionId = this.extractSessionId(sessionResult);

      acpProcess.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: requestId++, method: 'session/close', params: { sessionId } })}\n`);

      return {
        ok: true,
        error: null,
        agentCapabilities: this.asRecord(this.asRecord(initializeResult)?.agentCapabilities),
        ...this.parseDiscoveryOptions(sessionResult),
        availableCommands,
      };
    } catch (error) {
      const message = this.errorMessage(error);
      return {
        ok: false,
        error: stderrOutput.snapshot().text.trim()
          ? `${message} (ACP diagnostic stderr; retainedBytes=${stderrOutput.snapshot().retainedBytes} discardedBytes=${stderrOutput.snapshot().discardedBytes})`
          : message,
        configOptions: [],
        modes: null,
        availableCommands: [],
      };
    } finally {
      params.abortSignal?.removeEventListener('abort', onAbort);
      rl.close();
      await (acpProcess.terminate ? acpProcess.terminate() : acpProcess.kill());
      await rl.closed;
    }
  }

  private async readWithTimeout(
    iterator: AsyncIterator<string>,
    request: JsonRpcRequest,
    handleClientRequest: (message: JsonRpcMessage) => Promise<void>,
    onSessionUpdate?: (update: unknown) => void,
    timeoutMs = ACP_DISCOVERY_TIMEOUT_MS,
  ): Promise<unknown> {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.readUntilResponse(iterator, request, handleClientRequest, onSessionUpdate),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error(`ACP ${request.method} timed out after ${timeoutMs / 1000}s`)), timeoutMs);
        }),
      ]);
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  }

  private parseConfigOptions(sessionResult: unknown): AcpConfigOption[] {
    const raw = this.asRecord(sessionResult)?.configOptions;
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((item) => this.parseConfigOption(item));
  }

  private buildSetConfigOptionParams(sessionId: string, option: AcpConfigOption, value: unknown): Record<string, unknown> {
    return {
      sessionId,
      configId: option.id,
      type: option.type === 'boolean' ? 'boolean' : 'id',
      value,
    };
  }

  private parseConfigOption(item: unknown): AcpConfigOption[] {
    const record = this.asRecord(item);
    const id = typeof record?.id === 'string' ? record.id : typeof record?.configId === 'string' ? record.configId : null;
    if (!record || !id) return [];

    const type: AcpConfigOption['type'] = record.type === 'boolean' ? 'boolean' : 'select';
    const options = type === 'select' ? this.parseConfigOptionValues(record.options) : undefined;

    return [
      {
        id,
        name: typeof record.name === 'string' ? record.name : id,
        description: typeof record.description === 'string' ? record.description : null,
        category: typeof record.category === 'string' ? record.category : null,
        type,
        currentValue: type === 'boolean' ? Boolean(record.currentValue) : typeof record.currentValue === 'string' ? record.currentValue : null,
        options,
      },
    ];
  }

  private parseConfigOptionValues(raw: unknown): AcpConfigOptionValue[] {
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((item) => {
      const record = this.asRecord(item);
      const value = typeof record?.value === 'string' ? record.value : null;
      if (!record || !value) return [];
      return [
        {
          value,
          name: typeof record.name === 'string' ? record.name : value,
          description: typeof record.description === 'string' ? record.description : null,
        },
      ];
    });
  }

  private parseSessionModes(sessionResult: unknown): AcpSessionModeState | null {
    const modes = this.asRecord(this.asRecord(sessionResult)?.modes);
    if (!modes || !Array.isArray(modes.availableModes)) return null;

    const availableModes = modes.availableModes.flatMap((item) => {
      const record = this.asRecord(item);
      const id = typeof record?.id === 'string' ? record.id : null;
      if (!record || !id) return [];
      return [
        {
          id,
          name: typeof record.name === 'string' ? record.name : id,
          description: typeof record.description === 'string' ? record.description : null,
        },
      ];
    });
    if (availableModes.length === 0) return null;

    return {
      currentModeId: typeof modes.currentModeId === 'string' ? modes.currentModeId : null,
      availableModes,
    };
  }

  private parseDiscoveryOptions(sessionResult: unknown): Pick<AcpDiscoveryResult, 'configOptions' | 'modes'> {
    const configOptions = this.parseConfigOptions(sessionResult);
    return {
      configOptions,
      // ACPs such as Cursor expose their Agent/Plan/Ask choice through both the
      // current config-options surface and the legacy modes surface. Prefer the
      // current representation so clients render and apply the choice once.
      modes: this.hasConfigModeOption(configOptions) ? null : this.parseSessionModes(sessionResult),
    };
  }

  private parseAvailableCommandsUpdate(update: unknown): AcpDiscoveryResult['availableCommands'] | null {
    const record = this.asRecord(update);
    if (record?.sessionUpdate !== 'available_commands_update' || !Array.isArray(record.availableCommands)) return null;
    return record.availableCommands.flatMap((item) => {
      const command = this.asRecord(item);
      const name = typeof command?.name === 'string' ? command.name.trim().replace(/^\/+/, '') : '';
      if (!name) return [];
      const input = this.asRecord(command?.input);
      return [
        {
          name,
          description: typeof command?.description === 'string' ? command.description.trim() : '',
          inputHint: typeof input?.hint === 'string' ? input.hint.trim() : null,
        },
      ];
    });
  }

  private hasConfigModeOption(configOptions: AcpConfigOption[]): boolean {
    return configOptions.some((option) => {
      const identifiers = [option.id, option.name, option.category].filter((value): value is string => typeof value === 'string');
      return identifiers.some((value) => value.trim().toLowerCase() === 'mode');
    });
  }

  private asRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private parseMessage(line: string): JsonRpcMessage | null {
    if (!line.trim()) return null;
    try {
      return JSON.parse(line) as JsonRpcMessage;
    } catch {
      this.logger.debug(`ACP stdout non-JSON line ignored: ${line.slice(0, 200)}`);
      return null;
    }
  }

  private extractSessionId(result: unknown): string {
    if (result && typeof result === 'object' && 'sessionId' in result && typeof result.sessionId === 'string') {
      return result.sessionId;
    }
    throw new Error(`ACP session/new response did not include sessionId: ${JSON.stringify(result)}`);
  }

  private extractSessionModelId(result: unknown): string | undefined {
    const models = this.asRecord(this.asRecord(result)?.models);
    const candidate = models?.currentModelId ?? models?.current_model_id;
    return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : undefined;
  }

  private extractText(value: unknown): string {
    if (!value) return '';
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map((item) => this.extractText(item)).join('');
    if (typeof value !== 'object') return '';
    const record = value as Record<string, unknown>;
    if (typeof record.text === 'string') return record.text;
    if ('content' in record) return this.extractText(record.content);
    return '';
  }

  private buildTransportPrompt(history: MessageEntity[], userPrompt: string, instructionBlocks: InstructionBlock[] = []): string {
    for (const message of history)
      if (journalTranscriptReferenceFromParts(message.streamParts)) throw new Error('JOURNAL_TRANSCRIPT_UNRESOLVED_PROVIDER_HISTORY');
    const systemPrompt = instructionBlocks.find((block) => block.source === 'agent')?.content.trim() ?? '';
    const instructionContexts = instructionBlocks.filter((block) => block.source !== 'agent');
    const contextMessages = this.toContextMessages(history, userPrompt);
    const currentMessage = contextMessages.at(-1);
    const historicalMessages = contextMessages.slice(0, -1);
    return [
      systemPrompt ? `<system>\n${systemPrompt}\n</system>` : '',
      instructionContexts.length ? `<instructions>\n${JSON.stringify(snapshotInstructionBlocks(instructionContexts))}\n</instructions>` : '',
      historicalMessages.length ? `<history>\n${JSON.stringify(historicalMessages)}\n</history>` : '',
      `<messages>\n${JSON.stringify(currentMessage ? [currentMessage] : [])}\n</messages>`,
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  private toContextMessages(history: MessageEntity[], userPrompt: string): Array<{ role: string; content: string; reasoning?: string }> {
    const messages = history.flatMap((message) => {
      const role = message.role === MessageRole.TOOL ? MessageRole.ASSISTANT : message.role;
      const content =
        role === MessageRole.ASSISTANT ? formatAssistantHistoryContent(message) : (message.input?.trim() ?? this.extractText(message.content).trim());
      if (!content) return [];
      const reasoning = role === MessageRole.ASSISTANT ? formatAssistantHistoryReasoning(message) : '';
      return [{ role, content, ...(reasoning ? { reasoning } : {}) }];
    });
    messages.push({ role: MessageRole.USER, content: userPrompt });
    return messages;
  }
}

/** Warm connections outlive their spawn signal; each prompt must observe its own cancellation. */
async function nextAcpMessage(iterator: AsyncIterator<string>, signal?: AbortSignal): Promise<IteratorResult<string>> {
  if (!signal) return iterator.next();
  signal.throwIfAborted();
  let onAbort: () => void = () => undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    const next = await Promise.race([iterator.next(), aborted]);
    signal.throwIfAborted();
    return next;
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}
