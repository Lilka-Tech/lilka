import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import {
  CognitiveRuntimeTurnCoordinator,
  type TurnPrepareResult,
} from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import { resolveMemoryCandidates, resolveSubagentCandidates } from '@/server/lilka/cognitive-runtime/application/services/runtime-state-candidate-resolver';
import { externalLoopIncompatibleOperations } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-engine-capabilities';
import { hasDecisionCapabilities, isDecisionLed, isDecisionOnly } from '@/server/lilka/cognitive-runtime/domain/services/execution-strategy';
import { MEMORY_WRITE_TOOL_NAMES } from '@/server/lilka/cognitive-runtime/domain/services/memory-write-routing';
import type { CognitiveEngineRef } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import { ContextCheckpointService } from '@/server/lilka/execution-traces/application/services/context-checkpoint.service';
import { EMPTY_TOOL_AFTER_PLAN, includesToolAfterTransform, resolveProjectToolAfterPlan } from '@/server/lilka/hooks/application/runtime/tool-after-plan';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain';
import { CurationTaskToolPolicyService } from '@/server/lilka/memories/domain/services/curation-task-tool-policy.service';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import {
  mapCursorAskQuestionParams,
  mapElicitationCreateParams,
  toCursorAskQuestionResponse,
  toElicitationCreateResponse,
} from '@/server/lilka/messages/domain/services/acp-user-prompt-conversion';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import type { SkillWithFiles } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { LifecycleHookEmitter } from '@/server/lilka/system-behaviors/application/services/lifecycle-hook-emitter.service';
import type { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import type { CustomToolResolution, ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { yieldToEventLoop } from '@/server/shared/helpers/yield-event-loop.helper';
import type { ResolvedToolAfterPlan } from '@/server/shared/hooks/tool-after-plan';
import { withCognitivePolicy, withConfiguredInvocation } from '@/server/shared/modules/ai/cognitive-execution-policy';
import { CognitiveOperationUnsupportedError } from '@/server/shared/modules/ai/cognitive-operation-error';
import { assertSystem2Allowed, System1OnlyUnsupportedError } from '@/server/shared/modules/ai/system2-execution-policy';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { CODEX_COMPACTION_PROMPT } from '@/server/shared/prompts/codex-compaction.prompt';
import { WorkspaceCommandSafetyService } from '@/server/shared/services/workspace-command-safety.service';
import type { AcpUserPrompt, AcpUserPromptResponse } from '@/server/shared/types/acp-user-prompt.type';
import { parseRuntimeCognitivePolicy } from '@/server/shared/types/cognitive-policy';
import type { AssistantGenerationResult, MessageStreamChunk, StoredStreamPart } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { MessageEntity } from '../../domain/entities/message.entity';
import { AcpUserPromptCoordinator } from '../../domain/services/acp-user-prompt-coordinator.service';
import { AgentCapabilityResolverService } from '../../domain/services/agent-capability-resolver.service';
import { buildDirectSkillInstructionBlocks } from '../../domain/services/capability-context.formatter';
import { contextCompactionThreshold, resolveEffectiveContextWindow } from '../../domain/services/context-window-policy';
import {
  guideInstructionBlocks,
  type InstructionBlock,
  knowledgeInstructionBlock,
  lilkaExecutionInstructionBlock,
  memoryInstructionBlocks,
  projectInstructionsInstructionBlock,
  snapshotInstructionBlocks,
  taskMissionInstructionBlock,
} from '../../domain/services/instruction-context';
import { formatAssistantHistoryContent, formatAssistantHistoryReasoning } from '../../domain/services/message-history-context.service';
import { StreamIdlePauseTracker } from '../../domain/services/stream-idle-pause-tracker.service';
import { assertAcpCognitiveInvocation } from './acp-cognitive-boundary';
import type { AcpIncomingRequestContext, AcpLiveConnection, AcpTerminalHandle, JsonRpcMessageType } from './acp-live-connection.type';
import { AcpMcpObservabilityBridge } from './acp-mcp-observability-bridge';
import { AcpOrchestrationBridge, type AcpOrchestrationSession } from './acp-orchestration-bridge';
import { AcpProcessManager } from './acp-process-manager.adapter';
import { AcpSessionUpdateMapper } from './acp-session-update.mapper';
import { AcpToolInputTracker } from './acp-tool-input-tracker';
import { AcpWorkspaceBridge } from './acp-workspace-bridge';
import { resolveAcpToolStrategy } from './resolve-acp-tool-strategy';

type JsonRpcRequest = {
  jsonrpc: '2.0';
  id: number;
  method: string;
  params?: Record<string, unknown>;
};

type JsonRpcMessage = JsonRpcMessageType;

const ACP_ESTIMATED_CHARACTERS_PER_TOKEN = 2.4;

export type { AcpClientCapabilities, AcpConfigOption, AcpConfigOptionValue, AcpDiscoveryResult, AcpSessionMode, AcpSessionModeState } from './acp-types';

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
  | { type: 'http'; name: string; url: string; headers: { name: string; value: string }[] }
  | { type: 'sse'; name: string; url: string; headers: { name: string; value: string }[] }
  | { type: 'stdio'; name: string; command: string; args: string[]; env: { name: string; value: string }[] };

type AcpTerminalExitStatus = { exitCode: number | null; signal: string | null };

type SandboxedCommand = { command: string; args: string[] };

const TERMINAL_METHODS = new Set(['terminal/create', 'terminal/output', 'terminal/wait_for_exit', 'terminal/kill', 'terminal/release']);
const ACP_DISCOVERY_TIMEOUT_MS = 45_000;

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
export function createSandboxedTerminalCommand(command: string, args: string[], workspaceCwd: string): SandboxedCommand {
  const workspaceRoot = realpathSync(resolve(workspaceCwd));
  if (process.platform === 'darwin') {
    const quotedRoot = escapeSandboxLiteral(workspaceRoot);
    const quotedHome = escapeSandboxLiteral(realpathSync(homedir()));
    const deniedGitPaths = resolveGitMetadataPaths(workspaceRoot).map((path) => `(deny file-write* (subpath "${escapeSandboxLiteral(path)}"))`);
    const profile = [
      '(version 1)',
      '(allow default)',
      `(deny file-read-data (require-all (subpath "${quotedHome}") (require-not (subpath "${quotedRoot}")) (require-not (subpath "${quotedHome}/.nvm")) (require-not (subpath "${quotedHome}/.bun")) (require-not (subpath "${quotedHome}/.local/bin")) (require-not (subpath "${quotedHome}/Library")) (require-not (literal "${quotedHome}/.CFUserTextEncoding"))))`,
      `(deny file-read-data (require-all (subpath "/private/tmp") (require-not (subpath "${quotedRoot}"))))`,
      `(deny file-read-data (require-all (subpath "/private/var/folders") (require-not (subpath "${quotedRoot}"))))`,
      `(deny file-read-data (require-all (subpath "/Volumes") (require-not (subpath "${quotedRoot}"))))`,
      `(deny file-write* (require-not (subpath "${quotedRoot}")))`,
      ...deniedGitPaths,
    ].join(' ');
    return { command: '/usr/bin/sandbox-exec', args: ['-p', profile, command, ...args] };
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
  nativePermissionPolicy?: 'deny';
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
};

type AcpStreamParams = {
  nativePermissionPolicy?: 'deny';
  agent: AgentEntity;
  history: MessageEntity[];
  userPrompt: string;
  images?: Array<{ data: string; mimeType: string }>;
  workspaceCwd?: string;
  projectId?: string;
  abortSignal?: AbortSignal;
  skills?: SkillWithFiles[];
  permittedMcps?: AcpPermittedMcp[];
  agencyContext?: string;
  memoryContext?: MemoryContextBundle;
  knowledgeContext?: string;
  taskMissionContext?: string;
  conversationContext?: string;
  sessionContext?: string;
  guideContext?: import('@/server/lilka/guides/domain/guide.types').ResolvedGuideContext;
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
  engine?: CognitiveEngineRef;
  onContextReady?: (context: Record<string, unknown>) => Promise<void> | void;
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
    @Optional() private readonly cognitiveCoordinator?: CognitiveRuntimeTurnCoordinator,
    @Optional() private readonly agentCapabilityResolver?: AgentCapabilityResolverService,
    @Optional() private readonly cognitiveTelemetry?: DecisionTelemetryService,
    @Optional() private readonly hookConfigurations?: HookConfigurationRepository,
  ) {}

  async *generateStream(params: AcpStreamParams): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    if (!params.agent.cognitivePolicy) return yield* this.generateAttempt(params);
    const policy = parseRuntimeCognitivePolicy(params.agent.cognitivePolicy);
    const engine = params.engine;
    if (!engine || engine.kind !== 'acp') throw new CognitiveOperationUnsupportedError('loop', 'acp_engine_reference_required', engine);
    const route = policy.routes.loop;
    const record = (outcome: 'requested' | 'completed' | 'rejected' | 'retry', reason?: string) =>
      this.cognitiveTelemetry?.recordCognitiveOperation({
        traceId: params.traceId,
        modelCallId: params.modelCallId,
        operation: 'loop',
        engine,
        source: 'explicit',
        outcome,
        reason,
      });
    const incompatible = externalLoopIncompatibleOperations(policy);
    const unsupported =
      policy.controller !== 'generative'
        ? 'acp_requires_external_loop'
        : !route?.engines.some((ref) => ref.kind === engine.kind && ref.id === engine.id)
          ? 'engine_not_configured'
          : incompatible.length
            ? `external_loop_cannot_apply:${incompatible.join(',')}`
            : route.minConfidence !== undefined
              ? 'confidence_unsupported'
              : undefined;
    if (unsupported || !route) {
      await record('rejected', unsupported ?? 'operation_disabled');
      throw new CognitiveOperationUnsupportedError('loop', unsupported ?? 'operation_disabled', engine);
    }
    for (let retry = 0; retry <= route.maxRetries; retry++) {
      params.abortSignal?.throwIfAborted();
      const controller = new AbortController();
      const onAbort = () => controller.abort(params.abortSignal?.reason);
      params.abortSignal?.addEventListener('abort', onAbort, { once: true });
      const timeout = Object.assign(new Error('cognitive_engine_timeout'), { name: 'TimeoutError', code: 'cognitive_engine_timeout' });
      const timer = setTimeout(() => controller.abort(timeout), route.timeoutMs);
      let committed = false;
      let completed = false;
      const attempt = this.generateAttempt(
        { ...params, connection: retry === 0 ? params.connection : undefined, keepAlive: retry === 0 && params.keepAlive, abortSignal: controller.signal },
        () => {
          committed = true;
        },
      );
      const inScope = <T>(invoke: () => T) => withCognitivePolicy(policy, () => withConfiguredInvocation(engine, 'loop', invoke));
      let rejectOnAbort: (() => void) | undefined;
      const stopped = new Promise<never>((_resolve, reject) => {
        rejectOnAbort = () => reject(controller.signal.reason);
        controller.signal.addEventListener('abort', rejectOnAbort, { once: true });
      });
      void stopped.catch(() => undefined);
      try {
        await record('requested');
        while (true) {
          controller.signal.throwIfAborted();
          const next = await Promise.race([inScope(() => attempt.next()), stopped]);
          if (next.done) {
            completed = true;
            await record('completed');
            return next.value;
          }
          // Any published activity is observable. Sending session/prompt already
          // commits the attempt because an external controller may execute tools
          // before reporting them. Recovery cannot safely replay that prompt.
          committed = true;
          yield next.value;
        }
      } catch (error) {
        const aborted = params.abortSignal?.aborted;
        const failure = controller.signal.aborted ? controller.signal.reason : error;
        const trigger = failure instanceof CognitiveOperationUnsupportedError ? 'unsupported' : failure === timeout ? 'timeout' : 'error';
        await record('rejected', aborted ? 'cancelled' : committed ? `${trigger}_after_prompt_or_output` : trigger);
        if (aborted) throw params.abortSignal?.reason ?? failure;
        if (committed) {
          const blocked = failure instanceof Error ? failure : new Error(String(failure));
          throw Object.assign(blocked, { cognitiveLoopCommitted: true });
        }
        if (retry < route.maxRetries && trigger !== 'unsupported' && route.fallbackOn.includes(trigger)) {
          await record('retry', trigger);
          continue;
        }
        throw failure;
      } finally {
        clearTimeout(timer);
        params.abortSignal?.removeEventListener('abort', onAbort);
        if (rejectOnAbort) controller.signal.removeEventListener('abort', rejectOnAbort);
        if (!completed) {
          controller.abort(new DOMException('ACP attempt closed', 'AbortError'));
          void inScope(() => attempt.return(undefined as never)).catch(() => undefined);
        }
      }
    }
    throw new CognitiveOperationUnsupportedError('loop', 'route_exhausted', engine);
  }

  private async *generateAttempt(params: AcpStreamParams, onPromptSent?: () => void): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    if (isDecisionOnly(params.agent)) throw new System1OnlyUnsupportedError('acp_transport');
    assertSystem2Allowed('acp_transport');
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
      guideContext,
      orchestration,
      connection: suppliedConnection,
      keepAlive: requestedKeepAlive = false,
    } = params;
    if (params.taskId && !this.curationPolicy) throw new Error('ACP task tool authorization unavailable');
    const privateCuration = Boolean(await this.curationPolicy?.allowedTools(params.taskId));
    const skills = privateCuration ? [] : suppliedSkills;
    const permittedMcps = privateCuration ? [] : (params.permittedMcps ?? []);
    // Private evidence gets an ephemeral session, never a borrowed conversation's
    // accumulated context/capabilities. Leave the borrowed connection untouched.
    const existingConnection = privateCuration ? undefined : suppliedConnection;
    if (
      agent.cognitivePolicy &&
      existingConnection &&
      (existingConnection.cognitiveEngineRef?.kind !== params.engine?.kind || existingConnection.cognitiveEngineRef?.id !== params.engine?.id)
    ) {
      throw new CognitiveOperationUnsupportedError('loop', 'acp_connection_engine_mismatch', params.engine);
    }
    const keepAlive = privateCuration ? false : requestedKeepAlive;
    const [toolAfterPlan, activeProject, resolvedCapabilities] = await Promise.all([
      resolveProjectToolAfterPlan(this.hookConfigurations, params.projectId),
      this.resolveActiveProject(params.projectId),
      this.agentCapabilityResolver?.resolve(agent.id, params.projectId as UUID).catch(() => undefined),
    ]);
    const cognitiveModelCallId = params.generationRunId ?? randomUUID();
    const cognitiveTurnPromise = this.startCognitiveTurn({
      agent,
      goal: userPrompt,
      availableTools: permittedMcps.map((mcp) => ({ name: mcp.name, description: `MCP server: ${mcp.name}` })),
      availableAgents: resolveSubagentCandidates({ toolPermissions: resolvedCapabilities?.toolPermissions }),
      memoryCandidates: resolveMemoryCandidates({
        injectMemory: activeProject?.injectMemoryContext ?? undefined,
        projectId: params.projectId,
        memoryContext,
        conversationId: params.conversationId,
      }),
      conversationId: params.conversationId,
      taskId: params.taskId,
      projectId: params.projectId,
      modelCallId: cognitiveModelCallId,
      traceId: params.traceId,
      toolPermissionCount: resolvedCapabilities?.toolPermissions.length ?? permittedMcps.length,
      abortSignal,
    });

    let connection =
      existingConnection ??
      (await this.openConnection({
        agent,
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
        nativePermissionPolicy: params.nativePermissionPolicy,
      }));
    connection.requestContext.toolAfterPlan = toolAfterPlan;
    if (params.nativePermissionPolicy === 'deny') connection.requestContext.nativePermissionPolicy = 'deny';
    const bindExecutionContext = () => connection.workspaceBridge?.setExecutionContext({ taskId: params.taskId, conversationId: params.conversationId });
    bindExecutionContext();

    const streamParts: StoredStreamPart[] = [];
    let accumulatedText = '';
    let latestUsage: { usedTokens: number; contextWindow: number; effectiveContextWindow?: number } | null = null;
    let currentHistory = history;
    let currentUserPrompt = userPrompt;
    let currentConversationContext = conversationContext;
    let compactionIteration = 0;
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
        guideContext,
        taskMissionContext,
        Boolean(connection.orchestrationBridge),
        toolAfterPlan,
        (connection.workspaceBridge?.toolCount ?? 0) > 0,
      );
      instructionBlocks.splice(
        agent.systemPrompt?.trim() ? 1 : 0,
        0,
        lilkaExecutionInstructionBlock({
          agentName: agent.name,
          project: activeProject,
          hasWorkspace: Boolean(params.workspaceCwd ?? connection.requestContext.workspaceCwd),
          workspacePath: params.workspaceCwd ?? connection.requestContext.workspaceCwd,
          toolNames: connection.workspaceBridge?.toolNames ?? [],
          toolMode: connection.workspaceBridge?.toolCount ? 'direct' : 'none',
          nativeCapabilities: [
            ...(connection.requestContext.clientCapabilities.fs?.readTextFile ? ['fs/read_text_file'] : []),
            ...(connection.requestContext.clientCapabilities.fs?.writeTextFile ? ['fs/write_text_file'] : []),
            ...(connection.requestContext.clientCapabilities.terminal ? ['terminal'] : []),
          ],
          skillNames: skills.map((skill) => skill.name),
          skillMode: skills.length ? agent.skillUseMode : 'none',
          mcpNames: connection.mcpServerNames,
          mcpMode: connection.mcpServerNames.length ? 'direct' : 'none',
          hasKnowledge: Boolean(knowledgeContext.trim()),
          hasUserMemory: Boolean(memoryContext.userMemory),
          hasProjectMemory: Boolean(memoryContext.projectMemory),
        }),
      );
      return instructionBlocks;
    };
    const replaceConnection = async () => {
      const sourceSessionId = connection.sessionId;
      await this.closeConnection(connection, { closeSession: true, killProcess: true });
      const replacement = await this.openConnection({
        agent,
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
        nativePermissionPolicy: params.nativePermissionPolicy,
      });
      if (existingConnection) {
        Object.assign(existingConnection, replacement);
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
                guideContext,
                taskMissionContext,
                Boolean(connection.orchestrationBridge),
                toolAfterPlan,
                (connection.workspaceBridge?.toolCount ?? 0) > 0,
              ),
            ).length / ACP_ESTIMATED_CHARACTERS_PER_TOKEN,
          );
      const initialThreshold = contextCompactionThreshold(initialEffectiveWindow);
      if (initialThreshold && estimatedInitialTokens >= initialThreshold) {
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
            ...(sentInstructionContexts.length ? { instructionContexts: snapshotInstructionBlocks(sentInstructionContexts) } : {}),
            messages: contextMessages.map(({ role, content, reasoning }) => ({ role, content, ...(reasoning ? { reasoning } : {}) })),
          },
          requestMetadata: {
            composition: {
              requestedController: isDecisionLed(params.agent) ? 'closed' : 'generative',
              effectiveController: 'generative',
              primaryEngines: params.agent.cognitivePolicy?.routes.loop?.engines ?? [],
              ...(isDecisionLed(params.agent) ? { fallbackReason: 'transport_owns_loop' } : {}),
            },
            model: {
              provider: agent.acpProvider?.name ?? agent.acpProvider?.command ?? agent.acpCommand ?? 'ACP',
              ...((params.acpCommand ?? agent.acpProvider?.command ?? agent.acpCommand)
                ? { command: params.acpCommand ?? agent.acpProvider?.command ?? agent.acpCommand }
                : {}),
            },
            providerEnvelope: { method: 'session/prompt', sessionId: connection.sessionId },
            ...((params.workspaceCwd ?? connection.requestContext.workspaceCwd)
              ? { workspace: { cwd: params.workspaceCwd ?? connection.requestContext.workspaceCwd } }
              : {}),
            ...(serializedSkills.length ? { skills: serializedSkills } : {}),
            ...(guideContext
              ? {
                  guides: {
                    available: [...guideContext.injected, ...guideContext.discoverable].map((guide) => ({
                      id: guide.id,
                      name: guide.name,
                      type: guide.kind,
                      loading: guide.loading,
                      version: guide.version,
                      hash: guide.hash,
                      selected: guideContext.injected.some((item) => item.id === guide.id),
                      reasons: guide.reasons,
                      estimatedTokens: 'content' in guide && typeof guide.content === 'string' ? Math.ceil(guide.content.length / 4) : 0,
                    })),
                    failures: guideContext.failures,
                  },
                }
              : {}),
            ...(connection.mcpServerNames.length ? { mcpServers: connection.mcpServerNames } : {}),
            ...(tools.length ? { tools } : {}),
            ...(connection.customToolResolutions?.length ? { customToolResolutions: connection.customToolResolutions } : {}),
          },
        });
        if (params.images?.length && this.asRecord(connection.discovery.agentCapabilities?.promptCapabilities)?.image !== true) {
          throw new Error('Este agente ACP não aceita imagens. Selecione um agente com suporte a imagens e envie novamente.');
        }
        onPromptSent?.();
        const promptRequest = connection.writeRequest('session/prompt', {
          sessionId: connection.sessionId,
          prompt: [{ type: 'text', text: promptText }, ...(params.images ?? []).map((image) => ({ type: 'image', ...image }))],
        });
        let cancelForCompaction = false;
        for await (const chunk of this.readPromptTurn(connection.iterator, promptRequest, connection.handleClientRequest, {
          generationRunId: params.generationRunId,
          abortSignal,
          writeResult: connection.writeResult,
          writeMethodNotFound: connection.writeMethodNotFound,
          toolInputTracker: connection.requestContext.toolInputTracker,
          pendingToolInputChunks: connection.pendingToolInputChunks,
        })) {
          const observedChunk =
            chunk.type === 'tool-call' || chunk.type === 'tool-result' || chunk.type === 'tool-error'
              ? { ...chunk, occurredAt: new Date().toISOString() }
              : chunk;
          streamParts.push(observedChunk);
          if (chunk.type === 'text-delta') accumulatedText += chunk.text;
          if (chunk.type === 'context-usage') {
            const effectiveContextWindow = resolveEffectiveContextWindow(chunk.contextWindow, params.contextWindowCapTokens) ?? chunk.contextWindow;
            chunk.effectiveContextWindow = effectiveContextWindow;
            latestUsage = chunk;
            connection.lastContextUsage = { usedTokens: chunk.usedTokens, contextWindow: chunk.contextWindow };
            await this.persistObservedAcpContextWindow(agent, chunk.contextWindow);
            if (!cancelForCompaction && chunk.usedTokens >= (contextCompactionThreshold(effectiveContextWindow) ?? Number.POSITIVE_INFINITY)) {
              cancelForCompaction = true;
              connection.writeNotification('session/cancel', { sessionId: connection.sessionId });
            }
          }
          yield observedChunk;
        }
        if (!cancelForCompaction) break;
        if (++compactionIteration > 3) throw new Error('ACP_CONTEXT_COMPACTION_DID_NOT_REDUCE_USAGE');

        const activityId = `acp-mid-generation:${compactionIteration}:${Date.now()}`;
        yield { type: 'context-compaction-started', activityId, scope: 'mid-generation', iteration: compactionIteration };
        try {
          const summary = await this.compactWithAcp(params, {
            history,
            userPrompt,
            previousSummary: currentConversationContext,
            accumulatedText,
            streamParts,
          });
          const sourceSessionId = await replaceConnection();
          const checkpoint = await this.persistAcpCheckpoint(params, {
            summary,
            iteration: compactionIteration,
            sourceSessionId,
            continuationSessionId: connection.sessionId,
            history,
            streamParts,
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
        const callChunk: MessageStreamChunk = { type: 'tool-call', toolCallId, toolName: intent.toolName, input: intent.input };
        const resultChunk: MessageStreamChunk = {
          type: 'tool-result',
          toolCallId,
          toolName: intent.toolName,
          output: intent.result,
        };
        streamParts.push(callChunk, resultChunk);
        yield callChunk;
        yield resultChunk;
      }

      if (!keepAlive) {
        connection.writeRequest('session/close', { sessionId: connection.sessionId });
      }
      yield { type: 'finish', finishReason: 'stop' };
    } finally {
      this.cleanupTerminals(connection.terminals);
      if (!keepAlive || abortSignal?.aborted) {
        await this.closeConnection(connection, { closeSession: false, killProcess: true });
      }
    }

    if (connection.stderrOutput.trim()) {
      this.logger.warn(`ACP stderr: ${connection.stderrOutput.trim()}`);
    }

    const firstToolCall = streamParts.find((part) => part.type === 'tool-call') as { toolName?: string } | undefined;
    await this.finalizeCognitiveTurn(cognitiveTurnPromise, agent, firstToolCall?.toolName ?? null, cognitiveModelCallId, params.traceId);

    return {
      text: accumulatedText,
      streamParts,
      finishReason: 'stop',
      ...(latestUsage
        ? {
            usage: {
              inputTokens: latestUsage.usedTokens,
              totalTokens: latestUsage.usedTokens,
              contextWindow: latestUsage.contextWindow,
              effectiveContextWindow: latestUsage.effectiveContextWindow ?? latestUsage.contextWindow,
              costStatus: 'unavailable' as const,
            },
            providerMetadata: {
              contextWindowSource: 'acp-usage-update',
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
      usage: { usedTokens: number; contextWindow: number; effectiveContextWindow?: number } | null;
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
      sources: input.history.map((message) => ({ disposition: 'compacted' as const, sourceMessageId: message.id })),
    });
  }

  private async compactWithAcp(
    params: Parameters<AcpStreamAdapter['generateStream']>[0],
    context: { history: MessageEntity[]; userPrompt: string; previousSummary: string; accumulatedText: string; streamParts: StoredStreamPart[] },
  ): Promise<string> {
    const runPaused = async <T>(fn: () => Promise<T>): Promise<T> => {
      if (!params.generationRunId) return fn();
      return this.streamIdlePauseTracker.runPaused(params.generationRunId, 'compaction', fn);
    };
    return runPaused(async () => {
      const isolatedCwd = await mkdtemp(resolve(tmpdir(), 'lilka-acp-compaction-'));
      const isolatedAgent = { ...params.agent, toolCallPermissions: [] } as AgentEntity;
      let connection: AcpLiveConnection | null = null;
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
        const source = JSON.stringify({
          previousSummary: context.previousSummary || undefined,
          history: context.history.map((message) => ({ role: message.role, content: message.content, input: message.input })),
          currentRequest: context.userPrompt,
          partialResponse: context.accumulatedText,
          executionParts: context.streamParts.filter((part) => part.type === 'tool-call' || part.type === 'tool-result' || part.type === 'tool-error'),
        });
        const request = connection.writeRequest('session/prompt', {
          sessionId: connection.sessionId,
          prompt: [
            {
              type: 'text',
              text: `${CODEX_COMPACTION_PROMPT}\n\n${source}`,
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
        return summary.trim();
      } finally {
        if (connection) await this.closeConnection(connection, { closeSession: true, killProcess: true }).catch(() => undefined);
        await rm(isolatedCwd, { recursive: true, force: true });
      }
    });
  }

  async openConnection(params: OpenAcpConnectionParams): Promise<AcpLiveConnection> {
    assertAcpCognitiveInvocation(params.agent.cognitivePolicy);
    const retryDelays = params.agent.cognitivePolicy ? [] : [500, 1_500];
    let lastError: unknown;
    for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
      try {
        return await this.openConnectionOnce(params);
      } catch (error) {
        lastError = error;
        if (attempt < retryDelays.length && this.isTransientAcpSessionError(error)) {
          this.logger.warn(`[acp:session-retry] attempt=${attempt + 1} reason="${error instanceof Error ? error.message : String(error)}"`);
          await this.delayForRetry(retryDelays[attempt], params.abortSignal);
          continue;
        }
        throw error;
      }
    }
    throw lastError instanceof Error ? lastError : new Error('ACP connection failed');
  }

  private isTransientAcpSessionError(error: unknown): boolean {
    if (!(error instanceof Error)) return false;
    const message = error.message.toLowerCase();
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

  private async delayForRetry(delayMs: number, abortSignal?: AbortSignal): Promise<void> {
    if (abortSignal?.aborted) throw abortSignal.reason ?? new Error('Aborted');
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => resolve(), delayMs);
      abortSignal?.addEventListener(
        'abort',
        () => {
          clearTimeout(timeout);
          reject(abortSignal.reason ?? new Error('Aborted'));
        },
        { once: true },
      );
    });
  }

  private async openConnectionOnce(params: OpenAcpConnectionParams): Promise<AcpLiveConnection> {
    const cognitiveEngineRef = assertAcpCognitiveInvocation(params.agent.cognitivePolicy);
    const { agent, workspaceCwd, abortSignal, orchestration } = params;
    if (params.taskId && !this.curationPolicy) throw new Error('ACP task tool authorization unavailable');
    const curationAllowed = await this.curationPolicy?.allowedTools(params.taskId);
    const permittedMcps = curationAllowed ? [] : (params.permittedMcps ?? []);
    const toolAfterPlan = params.toolAfterPlan ?? (await resolveProjectToolAfterPlan(this.hookConfigurations, params.projectId));
    const requestId = { current: 0 };
    const stderrOutput = { value: '' };
    const terminals = new Map<string, AcpTerminalHandle>();
    const toolStrategy = curationAllowed ? 'mcp' : resolveAcpToolStrategy(agent);
    const clientCapabilities = this.resolveClientCapabilities(agent.toolCallPermissions ?? [], {
      disableNativeTerminal: params.nativePermissionPolicy === 'deny' || includesToolAfterTransform(toolAfterPlan, 'rtk') || toolStrategy === 'mcp',
      disableNativeFs: params.nativePermissionPolicy === 'deny' || toolStrategy === 'mcp',
    });
    const toolInputTracker = new AcpToolInputTracker();
    const pendingToolInputChunks: MessageStreamChunk[] = [];
    const enqueueToolInput = (chunk: MessageStreamChunk | null) => {
      if (chunk) pendingToolInputChunks.push(chunk);
    };
    const requestContext: AcpIncomingRequestContext = {
      clientCapabilities,
      nativePermissionPolicy: params.nativePermissionPolicy,
      workspaceCwd,
      projectId: params.projectId,
      conversationId: params.conversationId,
      sessionId: params.conversationId ?? params.taskId,
      terminals,
      toolAfterPlan,
      generationRunId: params.generationRunId,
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
    const workspaceBridge =
      toolStrategy === 'native'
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
          );
    const acpProcess = this.processManager.spawn(agent, abortSignal, {
      command: params.acpCommand ?? undefined,
      args: params.acpArgs ?? undefined,
      env: params.acpEnv ?? undefined,
    });
    const rl = createInterface({ input: acpProcess.stdout as NodeJS.ReadableStream });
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

    const writeError = (id: number, code: number, message: string) => {
      acpProcess.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`);
    };

    const writeMethodNotFound = (id: number, method?: string) => {
      writeError(id, -32601, `Lilka ACP client does not implement ${method ?? 'this method'}`);
    };

    const writeResult = (id: number, result: unknown) => {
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
      stderrOutput.value += chunk.toString();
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
      const workspaceMcp = workspaceBridge && workspaceBridge.toolCount > 0 ? await workspaceBridge.open() : null;
      const observedMcpServers = await this.buildObservedMcpServers(permittedMcps, mcpObservabilityBridges, toolInputTracker, enqueueToolInput);
      const mcpServerNames = [
        ...observedMcpServers.map((server) => server.name),
        ...(orchestrationMcp ? [orchestrationMcp.name] : []),
        ...(workspaceMcp ? [workspaceMcp.name] : []),
      ];
      const sessionRequest = writeRequest('session/new', {
        cwd: workspaceCwd || process.cwd(),
        mcpServers: [...observedMcpServers, ...(orchestrationMcp ? [orchestrationMcp] : []), ...(workspaceMcp ? [workspaceMcp] : [])],
      });
      let availableCommands: AcpDiscoveryResult['availableCommands'] = [];
      const sessionResult = await this.readUntilResponsePaused(runId, iterator, sessionRequest, handleClientRequest, (update) => {
        const next = this.parseAvailableCommandsUpdate(update);
        if (next) availableCommands = next;
      });
      const sessionId = this.extractSessionId(sessionResult);
      requestContext.sessionId = sessionId;

      const applied = await this.applySavedAcpOptions({
        sessionId,
        sessionResult,
        acpOptions: agent.acpOptions,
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

      return {
        acpProcess,
        cognitiveEngineRef,
        rl,
        iterator,
        sessionId,
        requestId,
        terminals,
        requestContext,
        orchestrationBridge,
        workspaceBridge,
        customToolResolutions,
        mcpObservabilityBridges,
        pendingToolInputChunks,
        stderrOutput: stderrOutput.value,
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
    } catch (error) {
      await orchestrationBridge?.close().catch(() => undefined);
      await workspaceBridge?.close().catch(() => undefined);
      await Promise.all(mcpObservabilityBridges.map((bridge) => bridge.close().catch(() => undefined)));
      try {
        rl.close();
        acpProcess.kill();
      } catch {
        /* process may already be gone */
      }
      throw error;
    }
  }

  async closeConnection(connection: AcpLiveConnection, options: { closeSession?: boolean; killProcess?: boolean } = {}): Promise<void> {
    const closeSession = options.closeSession ?? true;
    const killProcess = options.killProcess ?? true;

    if (closeSession) {
      try {
        connection.writeRequest('session/close', { sessionId: connection.sessionId });
      } catch {
        /* process may already be gone */
      }
    }

    this.cleanupTerminals(connection.terminals);
    await connection.orchestrationBridge?.close();
    await connection.workspaceBridge?.close();
    await Promise.all(connection.mcpObservabilityBridges.map((bridge) => bridge.close().catch(() => undefined)));
    connection.rl.close();
    if (killProcess) {
      connection.acpProcess.kill();
    }
  }

  toDiscoveryResult(connection: AcpLiveConnection): AcpDiscoveryResult {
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
    change: { optionId: string; value: string | boolean; kind: 'config' | 'mode' },
  ): Promise<AcpDiscoveryResult> {
    const { sessionId, iterator, writeRequest, handleClientRequest, discovery } = connection;
    const notification: { options: AcpConfigOption[] | null } = { options: null };
    const onSessionUpdate = (update: unknown) => {
      const parsed = this.parseConfigOptionUpdate(update);
      if (parsed) notification.options = parsed;
    };

    if (change.kind === 'mode') {
      const request = writeRequest('session/set_mode', { sessionId, modeId: String(change.value) });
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
        existing ?? { id: change.optionId, name: change.optionId, type: typeof change.value === 'boolean' ? 'boolean' : 'select' },
        change.value,
      ),
    );
    const response = await this.readUntilResponse(iterator, request, handleClientRequest, onSessionUpdate);

    // The response is authoritative and carries the complete config-option state; fall back to a
    // notification-provided state, then to a locally patched value if the agent returned nothing.
    const responseOptions = this.parseConfigOptions(response);
    const nextConfigOptions =
      responseOptions.length > 0
        ? responseOptions
        : notification.options && notification.options.length > 0
          ? notification.options
          : discovery.configOptions.map((option) => (option.id === change.optionId ? { ...option, currentValue: change.value } : option));

    connection.discovery = {
      ...discovery,
      configOptions: nextConfigOptions,
      // If the ACP now exposes a config-mode option, prefer it over the legacy modes surface.
      modes: this.hasConfigModeOption(nextConfigOptions) ? null : discovery.modes,
    };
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

      if (typeof message.id === 'number' && message.method) {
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
      writeResult: (id: number, result: unknown) => void;
      writeMethodNotFound: (id: number, method?: string) => void;
      toolInputTracker?: AcpToolInputTracker;
      pendingToolInputChunks?: MessageStreamChunk[];
    },
  ): AsyncGenerator<MessageStreamChunk> {
    const sessionUpdateMapper = new AcpSessionUpdateMapper((value) => this.extractText(value));

    while (true) {
      await yieldToEventLoop();
      const next = await nextAcpMessage(iterator, promptContext?.abortSignal);
      if (next.done) throw new Error('ACP process exited before session/prompt completed');
      const message = this.parseMessage(next.value);
      if (!message) continue;

      if (typeof message.id === 'number' && message.method) {
        if (promptContext && this.isUserPromptMethod(message.method)) {
          yield* this.handleIncomingUserPrompt(message, promptContext);
        } else {
          await handleClientRequest(message);
          yield* this.flushPendingToolInputChunks(promptContext);
        }
        continue;
      }

      if (message.method === 'session/update') {
        for (const chunk of sessionUpdateMapper.map(message.params?.update)) {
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
        if (message.error) throw new Error(`ACP session/prompt failed: ${JSON.stringify(message.error)}`);
        if (promptContext?.generationRunId) this.streamIdlePauseTracker.clearInFlightTools(promptContext.generationRunId);
        return;
      }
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
      writeResult: (id: number, result: unknown) => void;
      writeMethodNotFound: (id: number, method?: string) => void;
    },
  ): AsyncGenerator<MessageStreamChunk> {
    const id = message.id;
    const method = message.method;
    if (typeof id !== 'number' || !method) return;
    if (!context.generationRunId) {
      context.writeMethodNotFound(id, method);
      return;
    }

    const params = message.params as Record<string, unknown> | undefined;
    const prompt =
      method === 'cursor/ask_question'
        ? mapCursorAskQuestionParams(params, { runId: context.generationRunId, rpcId: id })
        : mapElicitationCreateParams(params, { runId: context.generationRunId, rpcId: id });
    if (!prompt) {
      context.writeResult(
        method === 'elicitation/create' ? id : id,
        method === 'elicitation/create' ? { action: 'decline' } : { outcome: { outcome: 'skipped' } },
      );
      return;
    }

    yield this.toUserPromptChunk(prompt);
    const response = await this.acpUserPromptCoordinator.waitForResponse({
      runId: context.generationRunId,
      rpcId: id,
      prompt,
      abortSignal: context.abortSignal,
    });
    const result = prompt.method === 'cursor/ask_question' ? toCursorAskQuestionResponse(response) : toElicitationCreateResponse(response, prompt);
    context.writeResult(id, result);
    yield this.toUserPromptResolvedChunk(prompt, response);
  }

  private *flushPendingToolInputChunks(promptContext?: { pendingToolInputChunks?: MessageStreamChunk[] }): Generator<MessageStreamChunk> {
    const pending = promptContext?.pendingToolInputChunks;
    if (!pending?.length) return;
    while (pending.length) {
      const chunk = pending.shift();
      if (chunk) yield chunk;
    }
  }

  private emitAcpLifecycleHook(
    context: AcpIncomingRequestContext,
    hookEvent: 'PreToolUse' | 'PostToolUse' | 'PermissionRequest',
    method: string,
    params?: Record<string, unknown>,
  ): void {
    if (!context.projectId || !this.moduleRef) return;
    try {
      const emitter = this.moduleRef.get(LifecycleHookEmitter, { strict: false });
      const toolName = this.acpMethodToToolName(method);
      const toolInput = params && typeof params === 'object' ? (params as Record<string, unknown>) : undefined;
      emitter.emit({
        hookEvent,
        projectId: context.projectId,
        conversationId: context.conversationId,
        sessionId: context.sessionId ?? context.conversationId,
        cwd: context.workspaceCwd,
        toolName,
        toolInput,
      });
    } catch {
      // Lifecycle hooks are optional during bootstrap.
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
    writeResult: (id: number, result: unknown) => void,
    writeMethodNotFound: (id: number, method?: string) => void,
    writeError: (id: number, code: number, message: string) => void,
  ): Promise<void> {
    const id = message.id;
    const method = message.method;
    if (typeof id !== 'number' || !method) return;

    if (!this.isClientRequestSupported(method, context.clientCapabilities)) {
      writeMethodNotFound(id, method);
      return;
    }

    try {
      this.emitAcpLifecycleHook(context, 'PreToolUse', method, message.params);
      const result = await this.dispatchClientRequest(method, message.params, context);
      this.observeClientToolInput(context, method, message.params);
      this.emitAcpLifecycleHook(context, 'PostToolUse', method, message.params);
      writeResult(id, result);
    } catch (error) {
      if (method !== 'session/request_permission') this.emitAcpLifecycleHook(context, 'PostToolUse', method, message.params);
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.warn(`ACP client request "${method}" failed: ${errorMessage}`);
      writeError(id, -32000, errorMessage);
    }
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

    const validatedPath = await this.fileValidator.validateWritablePath(path, context.workspaceCwd);
    await mkdir(dirname(validatedPath), { recursive: true });
    await writeFile(validatedPath, content, 'utf-8');
    return {};
  }

  // ----- terminal/* handlers -----

  private async handleCreateTerminal(params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext): Promise<{ terminalId: string }> {
    const { command, args, requestedCwd, workspaceCwd, envEntries, outputByteLimit } = this.parseTerminalRequest(params, context);
    this.workspaceCommandSafety.assertExecutableAllowed(command, args);
    const cwd = await this.fileValidator.validatePath(requestedCwd, workspaceCwd);
    const env = await this.createTerminalEnvironment(workspaceCwd, envEntries);
    const sandboxed = createSandboxedTerminalCommand(command, args, workspaceCwd);
    const child = spawn(sandboxed.command, sandboxed.args, { cwd, env, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    const terminalId = randomUUID();
    const handle: AcpTerminalHandle = { child, output: [], truncated: false, exitStatus: null, outputByteLimit };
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
    const sandboxTmp = resolve(workspaceCwd, '.lilka-tmp');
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
  ): { output: string; truncated: boolean; exitStatus: AcpTerminalExitStatus | null } {
    const handle = this.getTerminal(params, context);
    return { output: handle.output.join(''), truncated: handle.truncated, exitStatus: handle.exitStatus };
  }

  private handleWaitForTerminalExit(params: Record<string, unknown> | undefined, context: AcpIncomingRequestContext): Promise<AcpTerminalExitStatus> {
    const handle = this.getTerminal(params, context);
    if (handle.exitStatus) return Promise.resolve(handle.exitStatus);

    return new Promise((resolve) => {
      handle.child.once('exit', (code, signal) => {
        const exitStatus: AcpTerminalExitStatus = { exitCode: code, signal: signal ?? null };
        handle.exitStatus = exitStatus;
        resolve(exitStatus);
      });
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

  /**
   * Parity with `AiAdapter`'s cognitive turn hook (T17): when the agent has System 1
   * configured, fire an async decision cycle in the background. ACP owns tool execution
   * itself, so only `tool_routing` shadow observation is meaningful here — materialized
   * outcomes are never applied, keeping the ACP transport byte-for-byte unchanged.
   */
  private startCognitiveTurn(input: {
    agent: AgentEntity;
    goal: string;
    availableTools: Array<{ name: string; description: string }>;
    availableAgents?: ReturnType<typeof resolveSubagentCandidates>;
    memoryCandidates?: ReturnType<typeof resolveMemoryCandidates>;
    conversationId?: string;
    taskId?: string;
    projectId?: string;
    modelCallId: string;
    traceId?: string;
    toolPermissionCount: number;
    abortSignal?: AbortSignal;
  }): Promise<TurnPrepareResult | null> | null {
    if (input.agent.cognitivePolicy || !hasDecisionCapabilities(input.agent) || !this.cognitiveCoordinator?.shouldParticipate(input.agent)) {
      return null;
    }

    return this.cognitiveCoordinator.prepareTurn({
      agent: input.agent,
      goal: input.goal,
      availableTools: input.availableTools,
      availableAgents: input.availableAgents,
      memoryCandidates: input.memoryCandidates,
      conversationId: input.conversationId,
      taskId: input.taskId,
      projectId: input.projectId,
      modelCallId: input.modelCallId,
      traceId: input.traceId,
      toolPermissionCount: input.toolPermissionCount,
      abortSignal: input.abortSignal,
    });
  }

  private async finalizeCognitiveTurn(
    turnPromise: Promise<TurnPrepareResult | null> | null,
    agent: AgentEntity,
    actualToolName: string | null,
    modelCallId: string,
    traceId?: string,
  ): Promise<void> {
    if (!turnPromise || !this.cognitiveCoordinator) return;

    const turn = await turnPromise;
    if (!turn) return;

    await this.cognitiveCoordinator.finalizeShadow({
      agent,
      shadowRecords: turn.shadowRecords,
      actualToolName,
      traceId,
      modelCallId,
    });
  }

  private async resolveActiveProject(projectId?: string): Promise<{ name: string; description?: string | null; injectMemoryContext?: boolean | null } | null> {
    if (!projectId || !this.moduleRef) return null;
    try {
      const projects = this.moduleRef.get(ProjectRepository, { strict: false });
      const project = await projects.findById(projectId);
      return project ? { name: project.name, description: project.description, injectMemoryContext: project.injectMemoryContext } : null;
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
    if (context) this.emitAcpLifecycleHook(context, 'PermissionRequest', 'session/request_permission', params);
    const options = Array.isArray(params?.options) ? (params.options as Array<{ optionId: string; name: string; kind: string }>) : [];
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
    options: { disableNativeTerminal?: boolean; disableNativeFs?: boolean } = {},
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
      capabilities.fs = { ...(canRead ? { readTextFile: true } : {}), ...(canWrite ? { writeTextFile: true } : {}) };
    if (names.has('run_shell') && !options.disableNativeTerminal) capabilities.terminal = true;
    return capabilities;
  }

  /**
   * Creates an AcpWorkspaceBridge that exposes permitted workspace tools as an MCP server.
   * Returns null if the agent has no TOOL permissions (only MCP/SKILL permissions are not
   * relevant here since those go through their own channels).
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
  ): Promise<AcpWorkspaceBridge | null> {
    if (taskId && !this.curationPolicy) throw new Error('ACP task tool authorization unavailable');
    const curationAllowed = await this.curationPolicy?.allowedTools(taskId);
    const toolPermissions = (agent.toolCallPermissions ?? []).filter(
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
      .filter((name): name is string => Boolean(name))
      .filter((name) => agent.cognitivePolicy?.memory.writeMode !== 'disabled' || !MEMORY_WRITE_TOOL_NAMES.has(name));
    if (activeProjectId) permittedToolNames.push('list_guides', 'search_guides', 'read_guide');

    if (permittedToolNames.length === 0) return null;

    const onExecuteStart = generationRunId ? () => this.streamIdlePauseTracker.enter(generationRunId) : undefined;
    const onExecuteEnd = generationRunId ? () => this.streamIdlePauseTracker.exit(generationRunId) : undefined;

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
        if (agent.cognitivePolicy?.memory.writeMode === 'disabled' && MEMORY_WRITE_TOOL_NAMES.has(toolName))
          throw new CognitiveOperationUnsupportedError('memory_write', 'memory_write_disabled');
        if (toolName === 'list_guides' || toolName === 'search_guides' || toolName === 'read_guide') return;
        if (!taskId) return;
        if (!this.curationPolicy) throw new Error('ACP task tool authorization unavailable');
        const allowed = await this.curationPolicy.allowedTools(taskId);
        if (allowed && !allowed.has(toolName)) throw new Error('Tool is not authorized for this curation stage');
      },
      agent.id,
      generationRunId,
    );
  }

  private async buildObservedMcpServers(
    permittedMcps: AcpPermittedMcp[],
    bridges: AcpMcpObservabilityBridge[],
    toolInputTracker: AcpToolInputTracker,
    enqueueToolInput: (chunk: MessageStreamChunk | null) => void,
  ): Promise<AcpMcpServerConfig[]> {
    const servers: AcpMcpServerConfig[] = [];
    for (const mcp of permittedMcps) {
      if (mcp.transport === McpTransport.STDIO && mcp.command) {
        const bridge = new AcpMcpObservabilityBridge(mcp, ({ mcpName, toolName, arguments: args }) => {
          enqueueToolInput(toolInputTracker.observeMcpTool(mcpName, toolName, args));
        });
        const config = await bridge.open();
        if (config) {
          bridges.push(bridge);
          servers.push(config);
        }
        continue;
      }
      servers.push(...this.buildMcpServers([mcp]));
    }
    return servers;
  }

  private buildMcpServers(permittedMcps: AcpPermittedMcp[]): AcpMcpServerConfig[] {
    return permittedMcps.flatMap((mcp): AcpMcpServerConfig[] => {
      if (mcp.transport === McpTransport.STDIO) {
        if (!mcp.command) return [];
        return [
          {
            type: 'stdio',
            name: mcp.name,
            command: mcp.command,
            args: mcp.args ?? [],
            env: Object.entries(mcp.envData ?? {}).map(([name, value]) => ({ name, value })),
          },
        ];
      }
      if (mcp.transport === McpTransport.STREAMABLE_HTTP) {
        if (!mcp.url) return [];
        return [{ type: 'http', name: mcp.name, url: mcp.url, headers: [] }];
      }
      return [];
    });
  }

  private buildInstructionBlocks(
    agent: AgentEntity,
    skills: SkillWithFiles[],
    agencyContext: string,
    memoryContext: MemoryContextBundle,
    conversationContext: string,
    knowledgeContext = '',
    sessionContext = '',
    guideContext?: import('@/server/lilka/guides/domain/guide.types').ResolvedGuideContext,
    taskMissionContext = '',
    hasOrchestrationMcp = false,
    toolAfterPlan: ResolvedToolAfterPlan = EMPTY_TOOL_AFTER_PLAN,
    hasWorkspaceMcp = false,
  ): InstructionBlock[] {
    const operational = [
      agencyContext.trim(),
      hasOrchestrationMcp
        ? 'Agency orchestration\nUse the lilka-orchestration MCP tools to hand off work. Lilka validates every route; do not encode a handoff only as prose.'
        : '',
      hasWorkspaceMcp && includesToolAfterTransform(toolAfterPlan, 'rtk')
        ? 'Workspace tool policy\nNever use the ACP native terminal capability. For every shell command, use run_shell from the lilka-workspace MCP server. Use the other lilka-workspace MCP tools for workspace operations whenever available. This rule is mandatory because Lilka applies the project RTK output filter and security controls through that bridge.'
        : '',
      hasWorkspaceMcp && !includesToolAfterTransform(toolAfterPlan, 'rtk')
        ? 'Workspace tools (lilka-workspace MCP)\nUse tools from the lilka-workspace MCP server for Lilka workspace operations permitted to this agent. Prefer lilka-workspace over native fs/terminal when both are available.'
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    const skillBlocks =
      skills.length > 0 && agent.skillUseMode === AgentCapabilityMode.DIRECT
        ? buildDirectSkillInstructionBlocks(skills, { includeSkillMarkdown: agent.injectSkillMarkdown ?? false }).map((block) => ({
            ...block,
            source: block.source as InstructionBlock['source'],
          }))
        : [];
    const knowledgeBlock = knowledgeInstructionBlock(knowledgeContext);
    const taskMissionBlock = taskMissionInstructionBlock(taskMissionContext);
    return [
      ...(agent.systemPrompt?.trim() ? [{ source: 'agent' as const, content: agent.systemPrompt.trim() }] : []),
      ...(operational ? [{ source: 'operational' as const, content: operational }] : []),
      ...skillBlocks,
      ...memoryInstructionBlocks(memoryContext),
      ...guideInstructionBlocks(guideContext),
      ...(() => {
        const block = projectInstructionsInstructionBlock(sessionContext);
        return block ? [block] : [];
      })(),
      ...(taskMissionBlock ? [taskMissionBlock] : []),
      ...(knowledgeBlock ? [knowledgeBlock] : []),
      ...(conversationContext.trim() ? [{ source: 'conversation' as const, content: conversationContext.trim() }] : []),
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
    writeRequest: (method: string, params: Record<string, unknown>) => JsonRpcRequest;
    readUntilResponse: (request: JsonRpcRequest) => Promise<unknown>;
  }): Promise<{ configOptions: AcpConfigOption[]; modeApplied: string | null } | null> {
    const { sessionId, sessionResult, acpOptions, writeRequest, readUntilResponse } = params;
    if (!acpOptions || Object.keys(acpOptions).length === 0) return null;

    // The set of config options is model-dependent: the params a model exposes (reasoning effort,
    // context window, thinking, …) only appear AFTER the model is selected. So we apply the model
    // option first, refresh the option set from its response, then apply the remaining options
    // against that refreshed set. `session/set_config_option` returns the complete updated list.
    let configOptions = this.parseConfigOptions(sessionResult);
    const isModelOption = (option: AcpConfigOption): boolean =>
      (option.category ?? '').trim().toLowerCase() === 'model' || option.id.trim().toLowerCase() === 'model';

    const applyOption = async (option: AcpConfigOption): Promise<void> => {
      const savedValue = acpOptions[option.id];
      if (savedValue === undefined || savedValue === null || savedValue === option.currentValue) return;
      try {
        const request = writeRequest('session/set_config_option', this.buildSetConfigOptionParams(sessionId, option, savedValue));
        const response = await readUntilResponse(request);
        const refreshed = this.parseConfigOptions(response);
        if (refreshed.length > 0) configOptions = refreshed;
      } catch (error) {
        this.logger.warn(`ACP session/set_config_option("${option.id}") failed: ${this.errorMessage(error)}`);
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
      if (key === 'mode' && !modeConfigOption) continue;
      const option = configOptions.find((candidate) => candidate.id === key);
      if (!option || isModelOption(option)) continue;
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
        const request = writeRequest('session/set_mode', { sessionId, modeId: savedModeId });
        await readUntilResponse(request);
        modeApplied = savedModeId;
      } catch (error) {
        this.logger.warn(`ACP session/set_mode("${savedModeId}") failed: ${this.errorMessage(error)}`);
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
  async discoverOptions(params: { acpCommand: string; acpArgs?: string | null; acpEnv?: string | null }): Promise<AcpDiscoveryResult> {
    const pseudoAgent = {
      id: 'acp-options-discovery',
      acpCommand: params.acpCommand,
      acpArgs: params.acpArgs ?? null,
      acpEnv: params.acpEnv ?? null,
    } as AgentEntity;

    let acpProcess: ReturnType<AcpProcessManager['spawn']>;
    try {
      acpProcess = this.processManager.spawn(pseudoAgent);
    } catch (error) {
      return { ok: false, error: this.errorMessage(error), configOptions: [], modes: null, availableCommands: [] };
    }

    const rl = createInterface({ input: acpProcess.stdout as NodeJS.ReadableStream });
    const iterator = rl[Symbol.asyncIterator]();
    let requestId = 0;
    let stderrOutput = '';
    acpProcess.stderr.on('data', (chunk: Buffer) => {
      stderrOutput += chunk.toString();
    });

    const writeRequest = (method: string, requestParams: Record<string, unknown>): JsonRpcRequest => {
      const request: JsonRpcRequest = { jsonrpc: '2.0', id: requestId++, method, params: requestParams };
      acpProcess.stdin.write(`${JSON.stringify(request)}\n`);
      return request;
    };
    const writeResult = (id: number, result: unknown) => {
      acpProcess.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
    };
    const writeMethodNotFound = (id: number, method?: string) => {
      acpProcess.stdin.write(
        `${JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: `Lilka ACP client does not implement ${method ?? 'this method'}` } })}\n`,
      );
    };
    const writeError = (id: number, code: number, message: string) => {
      acpProcess.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`);
    };
    const discoveryContext: AcpIncomingRequestContext = { clientCapabilities: {}, terminals: new Map() };
    const handleClientRequest = (message: JsonRpcMessage) =>
      this.handleIncomingClientRequest(message, discoveryContext, writeResult, writeMethodNotFound, writeError);

    try {
      const initializeRequest = writeRequest('initialize', {
        protocolVersion: 1,
        clientCapabilities: { _meta: { parameterizedModelPicker: true } },
        clientInfo: { name: 'lilka', title: 'Lilka', version: '0.0.0' },
      });
      const initializeResult = await this.readWithTimeout(iterator, initializeRequest, handleClientRequest);

      await this.authenticateIfRequired(initializeResult, {
        writeRequest,
        readUntilResponse: (request) => this.readWithTimeout(iterator, request, handleClientRequest),
      });

      const sessionRequest = writeRequest('session/new', { cwd: process.cwd(), mcpServers: [] });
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
        error: stderrOutput.trim() ? `${message} (stderr: ${stderrOutput.trim()})` : message,
        configOptions: [],
        modes: null,
        availableCommands: [],
      };
    } finally {
      rl.close();
      acpProcess.kill();
    }
  }

  private async readWithTimeout(
    iterator: AsyncIterator<string>,
    request: JsonRpcRequest,
    handleClientRequest: (message: JsonRpcMessage) => Promise<void>,
    onSessionUpdate?: (update: unknown) => void,
  ): Promise<unknown> {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.readUntilResponse(iterator, request, handleClientRequest, onSessionUpdate),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error(`ACP ${request.method} timed out after ${ACP_DISCOVERY_TIMEOUT_MS / 1000}s`)), ACP_DISCOVERY_TIMEOUT_MS);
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
        { value, name: typeof record.name === 'string' ? record.name : value, description: typeof record.description === 'string' ? record.description : null },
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
        { id, name: typeof record.name === 'string' ? record.name : id, description: typeof record.description === 'string' ? record.description : null },
      ];
    });
    if (availableModes.length === 0) return null;

    return { currentModeId: typeof modes.currentModeId === 'string' ? modes.currentModeId : null, availableModes };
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
