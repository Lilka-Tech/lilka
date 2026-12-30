import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import type { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { resolveAgentCapabilityMode } from '@/server/lilka/agents/domain/services/agent-capability-mode.policy';
import { assertEvalSandboxToolCallAllowed } from '@/server/lilka/evals/domain/services/eval-sandbox-policy.helper';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { CurationTaskToolPolicyService } from '@/server/lilka/memories/domain/services/curation-task-tool-policy.service';
import { RemoteGitBranchService } from '@/server/lilka/projects/remote-branches/domain/services/remote-git-branch.service';
import { TaskCommentService } from '@/server/lilka/task-comments/domain/services/task-comment.service';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import {
  captureWorkspaceDirtyBaseline,
  checkDirtyBaselineViolation,
  promptExplicitlyAllowsRevert,
} from '@/server/lilka/tools/domain/services/workspace-dirty-baseline.guard';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { DiscoveryToolSetBuilder, isExecuteToolsCodeModeInput } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import { getAgencyRuntimeCapability, isAgencyRuntimeCapabilityExposed } from '@/server/lilka/tools/outbound/descriptors/runtime-capability.descriptors';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { isAsyncGeneratorFunction, isAsyncIterable } from '@/server/shared/helpers/async-iterable.helper';
import { toolExecutionFailureCode } from '@/server/shared/helpers/tool-execution-outcome';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { type AdvisorPolicy, resolveAdvisorPolicy } from '@/server/shared/types/advisor-policy';
import type { DomainToolSet, ToolSetBuildOptions } from '@/server/shared/types/message-generation.type';
import { resolveAutoExposedCapabilityTools } from '@/shared/models/model-pipeline-tasks';
import { ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import { GenerationRunHookDiagnosticsService } from '../../domain/services/generation-run-hook-diagnostics.service';
import { normalizeAgencyOutcomeLabel, validateSendTaskRoute } from '../../domain/services/send-task-route-validation';
import { allowsStationTool, assertStationMemoryScope, stationPermissions } from '../../domain/services/station-harness';
import { ToolSetBuilderService } from '../../domain/services/tool-set-builder.service';
import { validateAgentHarnessCapabilities } from './agent-harness-capabilities';

const CONVERSATION_MEMORY_TOOL_NAMES = [
  'configure_chronicle_runtime',
  'memory_engine_read',
  'memory_engine_create_draft',
  'memory_engine_update_draft',
  'memory_engine_evaluate',
  'memory_engine_propose_activation',

  'memory_retrieve',
  'memory_catalog',
  'memory_maintain',
  'memory_list',
  'memory_read',
  'memory_search',
  'memory_write',
  'memory_delete',
  'memory_move',

  'send_message_to_conversation',
  'list_recent_conversations',
  'search_conversations',
  'read_conversation_messages',
  'rename_current_conversation',
  'update_conversation_title',
  'list_operational_memory_tools',
  'read_operational_memory',
  'write_operational_memory',
  'list_investigative_memory_tools',
  'read_investigative_memory',
  'write_investigative_memory',
] as const;
const MEMORY_CURATION_WRITE_TOOL_NAMES = [
  'memory_engine_read',
  'memory_engine_create_draft',
  'memory_engine_update_draft',
  'memory_engine_evaluate',
  'memory_engine_propose_activation',

  'memory_retrieve',
  'memory_catalog',
  'memory_maintain',
  'memory_list',
  'memory_read',
  'memory_search',
  'memory_write',
  'memory_delete',
  'memory_move',

  'write_operational_memory',
  'write_investigative_memory',
  'publish_reassessment_decision',
  'read_reassessment_record',
] as const;
@Injectable()
export class ToolSetBuilderAdapter implements ToolSetBuilderContract {
  private tool!: typeof import('ai')['tool'];
  private jsonSchema!: typeof import('ai')['jsonSchema'];

  constructor(
    @InjectPinoLogger(ToolSetBuilderAdapter.name)
    private readonly logger: PinoLogger,
    private readonly domainService: ToolSetBuilderService,
    private readonly discoveryBuilder: DiscoveryToolSetBuilder,
    @Optional() private readonly taskComments?: TaskCommentService,
    @Optional() private readonly customToolRuntime?: CustomToolRuntimeService,
    @Optional() private readonly curationPolicy?: CurationTaskToolPolicyService,
    @Optional() private readonly moduleRef?: ModuleRef,
    @Optional() private readonly remoteGitBranches?: RemoteGitBranchService,
    @Optional() private readonly toolRegistry?: ToolRegistryContract,
  ) {}

  async buildToolSet(initialPermissions: ToolCallPermissionEntity[], initialOptions?: ToolSetBuildOptions): Promise<DomainToolSet> {
    let options: ToolSetBuildOptions | undefined = initialOptions;

    const evalSandbox = options?.evalSandbox;
    if (evalSandbox?.enabled) {
      options = { ...options, workspaceCwd: evalSandbox.rootDir };
    }
    const harness = options?.stationHarness;
    const permittedForStation = (name: string) => allowsStationTool(harness, name);
    let permissions = stationPermissions(initialPermissions, harness);
    const curationAllowed = await this.curationPolicy?.allowedTools(options?.taskContext?.taskId);
    if (curationAllowed) {
      permissions = permissions.filter(
        (permission) =>
          (!permission.kind || permission.kind === ToolCallPermissionKind.TOOL) &&
          permission.tool?.kind !== 'custom' &&
          !!permission.tool?.name &&
          curationAllowed.has(permission.tool.name),
      );
      options = {
        ...options,
        skillRefs: [],
        attachedSkills: [],
        subagentToolNames: [],
        subagentDiscovery: undefined,
        advisorBindings: undefined,
        toolExecutionMode: ToolExecutionMode.SYNC,
      };
    }
    ({ tool: this.tool, jsonSchema: this.jsonSchema } = await loadAiRuntime());
    this.logger.debug(`input=permissions.length=${permissions.length}`);
    const toolUseMode = resolveAgentCapabilityMode(options?.toolUseMode);
    const skillUseMode = resolveAgentCapabilityMode(options?.skillUseMode);
    const mcpUseMode = resolveAgentCapabilityMode(options?.mcpUseMode);
    const toolExecutionMode = options?.toolExecutionMode ?? ToolExecutionMode.SYNC;
    const permittedCustomRefs = new Set<string>();
    const customDefinitions = new Map<string, ToolDefinition>();
    for (const permission of permissions) {
      if (permission.kind && permission.kind !== ToolCallPermissionKind.TOOL) continue;
      const entity = permission.tool?.kind === 'custom' ? permission.tool : null;
      if (!entity) continue;
      const definition = await this.customToolRuntime?.definition(entity, options?.projectId, permittedCustomRefs, (resolution) =>
        options?.onCustomToolResolution?.({
          ...resolution,
          delivery: 'discovery',
        }),
      );
      if (definition) {
        customDefinitions.set(entity.id, definition);
        if (entity.ref) permittedCustomRefs.add(entity.ref);
      }
    }
    const permittedNames = this.domainService.extractPermittedNames(permissions, options);
    const permittedMcpNames = curationAllowed ? [] : this.domainService.extractPermittedMcpNames(permissions);
    const skillNames = this.domainService.extractSkillAccessNames(options).filter(permittedForStation);
    const projectToolsAccess = resolveProjectDotAgentsAccess(permissions, permittedNames, this.createDefinitionLookup());
    const autoExposedCapability =
      !evalSandbox?.enabled &&
      !curationAllowed &&
      (options?.toolUseMode as string | undefined) !== 'disabled' &&
      options?.engineCapabilities?.supportsTools !== false
        ? resolveAutoExposedCapabilityTools(options?.agentCapabilityModels, {
            readOnlyOnly: projectToolsAccess === 'read-only',
            deniedTools: options?.deniedToolNames?.length ? new Set(options.deniedToolNames) : undefined,
            deniedPacks: options?.deniedToolPacks?.length ? new Set(options.deniedToolPacks) : undefined,
          })
        : { toolNames: [], activePacks: [] };
    const autoToolNames = autoExposedCapability.toolNames.filter(permittedForStation);
    const effectivePermittedNames = Array.from(new Set([...permittedNames, ...autoToolNames]));
    validateAgentHarnessCapabilities({
      capabilities: options?.engineCapabilities,
      modes: { tool: toolUseMode, skill: skillUseMode, mcp: mcpUseMode },
      hasAuthorizedCapabilities: effectivePermittedNames.length > 0 || permittedMcpNames.length > 0 || skillNames.length > 0,
    });
    const progressiveNames = [...effectivePermittedNames, ...skillNames];

    const tools: DomainToolSet = {};
    const agencyDiscoveryTools = new Map<string, ToolDefinition>();

    // Synthetic per-advisor tools (`ask_advisor_<slug>`) are declaration-only and intercepted in
    // the generation stream.
    if (options?.advisorBindings) {
      Object.assign(tools, this.buildAdvisorTools(options.advisorBindings));
    }

    const includeDiscoveryMcp = permittedMcpNames.length > 0;
    const permittedNameSet = new Set(effectivePermittedNames);
    const sandboxAllowedSet = evalSandbox?.enabled ? new Set(evalSandbox.allowedTools?.length ? evalSandbox.allowedTools : effectivePermittedNames) : null;
    const isProjectToolAllowed = (name: string, definition: ToolDefinition): boolean =>
      permittedForStation(name) &&
      (sandboxAllowedSet
        ? sandboxAllowedSet.has(name)
        : isProjectDotAgentsToolAllowed(name, definition, projectToolsAccess, permittedNameSet, curationAllowed));
    const loadedProjectTools = projectToolsAccess !== 'none' ? await this.loadInitialProjectDotAgentsTools(options?.projectId, isProjectToolAllowed) : null;
    const allowDynamicTool = (name: string) => permittedForStation(name) && (!curationAllowed || curationAllowed.has(name)) && projectToolsAccess !== 'none';
    const hasInitialProjectTools = Boolean(loadedProjectTools && loadedProjectTools.tools.size > 0);
    const useDiscoveryForAgencyHelpers =
      progressiveNames.length > 0 || includeDiscoveryMcp || hasInitialProjectTools || options?.toolUseMode === AgentCapabilityMode.TOOL_NAMES;

    if (options?.taskContext?.agencyId) {
      const completionMode =
        options.taskContext.completionMode ??
        (options.taskContext.terminalStep ? 'task_terminal' : options.taskContext.canExitSubagency ? 'subagency_terminal' : 'handoff');
      const finalStepId = options.taskContext.finalStepId ?? null;
      const failStepId = options.taskContext.failStepId ?? null;
      const sendTaskDefinition = getAgencyRuntimeCapability('send_task');
      const exposeSendTask = isAgencyRuntimeCapabilityExposed('send_task', completionMode);
      if (exposeSendTask) {
        const executeSendTask = async (rawArgs: {
          instruction: string;
          targetStepId: string;
          label?: 'cancelado' | 'concluído' | 'falha' | 'cancelled' | 'completed' | 'done' | 'failed';
          observations?: string;
          artifacts?: string[];
          verification?: string;
          walkthrough?: string;
        }) => {
          const { instruction, targetStepId, label, observations, artifacts, verification, walkthrough } = rawArgs;
          const validation = validateSendTaskRoute({
            completionMode,
            continuousLoop: options.taskContext?.continuousLoop,
            finalStepId,
            failStepId,
            allowedNextStepIds: options.taskContext?.allowedNextStepIds,
            targetStepId,
            label: label ?? null,
            walkthrough: walkthrough ?? null,
            requireTerminalWalkthrough: completionMode !== 'subagency_terminal',
            catalog: options.taskContext?.stepCatalog ?? [
              ...(finalStepId ? [{ id: finalStepId, name: 'Finalizado' }] : []),
              ...(failStepId ? [{ id: failStepId, name: 'Falha' }] : []),
            ],
          });
          if (!validation.success) {
            return {
              success: false,
              isError: true,
              code: validation.code,
              error: validation.error,
              nextStep: validation.nextStep,
            };
          }
          const cleanObservations = typeof observations === 'string' && observations.trim() ? observations.trim() : undefined;
          const cleanArtifacts = Array.isArray(artifacts)
            ? artifacts.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim())
            : undefined;
          const cleanVerification = typeof verification === 'string' && verification.trim() ? verification.trim() : undefined;
          const cleanWalkthrough = typeof walkthrough === 'string' && walkthrough.trim() ? walkthrough.trim() : undefined;
          options.taskContext?.onSendTaskCaptured?.({
            instruction: typeof instruction === 'string' ? instruction : '',
            targetStepId: validation.resolvedStepId,
            label: normalizeAgencyOutcomeLabel(label),
            ...(cleanObservations ? { observations: cleanObservations } : {}),
            ...(cleanArtifacts?.length ? { artifacts: cleanArtifacts } : {}),
            ...(cleanVerification ? { verification: cleanVerification } : {}),
            ...(cleanWalkthrough ? { walkthrough: cleanWalkthrough } : {}),
          });
          return {
            success: true,
            targetStepId: validation.resolvedStepId,
            label: label ?? null,
            instructionPreview: typeof instruction === 'string' ? instruction.slice(0, 120) : '',
          };
        };

        tools.send_task = this.tool({
          description: sendTaskDefinition.description,
          inputSchema: this.jsonSchema<{
            instruction: string;
            targetStepId: string;
            label?: 'cancelado' | 'concluído' | 'falha' | 'cancelled' | 'completed' | 'done' | 'failed';
            observations?: string;
            artifacts?: string[];
            verification?: string;
            walkthrough?: string;
          }>(sendTaskDefinition.parametersSchema),
          execute: executeSendTask,
        }) as unknown as DomainToolSet[string];

        // Also expose send_task inside execute_tools single-tool and code_mode so models that
        // invoke await tools.send_task(...) or execute_tools({ name: "send_task" }) succeed cleanly.
        if (useDiscoveryForAgencyHelpers) {
          agencyDiscoveryTools.set('send_task', {
            ...sendTaskDefinition,
            directExpose: false,
            readOnly: false,
            execute: async (input) => executeSendTask(input as Parameters<typeof executeSendTask>[0]),
          });
        }
      }

      const registerAgencyHelper = (definition: ToolDefinition) => {
        if (curationAllowed && !curationAllowed.has(definition.name)) return;
        if (useDiscoveryForAgencyHelpers) {
          agencyDiscoveryTools.set(definition.name, definition);
          return;
        }
        tools[definition.name] = this.tool({
          description: definition.description,
          inputSchema: this.jsonSchema<Record<string, unknown>>(definition.parametersSchema),
          execute: async (input) => definition.execute?.(input),
        }) as unknown as DomainToolSet[string];
      };

      if (isAgencyRuntimeCapabilityExposed('post_task_comment', completionMode)) {
        const postTaskCommentDefinition = getAgencyRuntimeCapability('post_task_comment');
        registerAgencyHelper({
          ...postTaskCommentDefinition,
          readOnly: false,
          execute: async (input) => {
            const { body, evidence } = input as {
              body: string;
              evidence?: Array<{
                kind: 'message' | 'trace_event' | 'tool_event' | 'file' | 'revision' | 'comment';
                ref: string;
                label?: string;
              }>;
            };
            if (!this.taskComments)
              return {
                success: false,
                isError: true,
                code: 'TASK_COMMENTS_UNAVAILABLE',
                error: 'Task comments are unavailable.',
              };
            const comment = await this.taskComments.append({
              taskId: options.taskContext?.taskId ?? '',
              stepId: options.taskContext?.stepId ?? null,
              stepVisitId: options.taskContext?.stepVisitId ?? null,
              body,
              evidence: evidence ?? null,
              authorType: 'agent',
              authorId: options.agentId ?? null,
            });
            return {
              success: true,
              commentId: comment.id,
              createdAt: comment.createdAt.toISOString(),
            };
          },
        });
      }

      if (isAgencyRuntimeCapabilityExposed('list_task_comments', completionMode)) {
        const listTaskCommentsDefinition = getAgencyRuntimeCapability('list_task_comments');
        registerAgencyHelper({
          ...listTaskCommentsDefinition,
          readOnly: true,
          execute: async (input) => {
            const { stepId, attempt, cursor, limit } = (input ?? {}) as {
              stepId?: string;
              attempt?: number;
              cursor?: string;
              limit?: number;
            };
            if (!this.taskComments)
              return {
                success: false,
                isError: true,
                code: 'TASK_COMMENTS_UNAVAILABLE',
                comments: [],
                nextCursor: null,
                error: 'Task comments are unavailable.',
              };
            const page = await this.taskComments.list({
              taskId: options.taskContext?.taskId,
              stepId,
              attempt,
              cursor,
              limit,
            });
            return {
              comments: page.comments.map((comment) => ({
                id: comment.id,
                taskId: comment.taskId,
                stepId: comment.stepId ?? null,
                attempt: comment.attempt ?? null,
                authorType: comment.authorType,
                authorName: comment.authorName ?? null,
                body: comment.body,
                evidence: comment.evidence ?? [],
                executionScope: comment.executionScope ?? null,
                createdAt: comment.createdAt.toISOString(),
              })),
              nextCursor: page.nextCursor,
            };
          },
        });
      }

      if (isAgencyRuntimeCapabilityExposed('list_past_steps', completionMode)) {
        const listPastStepsDefinition = getAgencyRuntimeCapability('list_past_steps');
        registerAgencyHelper({
          ...listPastStepsDefinition,
          readOnly: true,
          execute: async () => {
            const resolveExecutions = options.taskContext?.resolveStepExecutions;
            if (!resolveExecutions)
              return {
                executions: [],
                message: 'No execution history available.',
              };
            const executions = await resolveExecutions();
            if (!executions.length)
              return {
                executions: [],
                message: 'No station executions recorded yet.',
              };
            return {
              executions: executions.map((exec, index) => ({
                index,
                stepId: exec.stepId,
                stepName: exec.stepName,
                agentName: exec.agentName ?? null,
                status: exec.status,
                attempt: exec.attempt ?? 1,
                outputPreview: exec.output ? exec.output.slice(0, 200) + (exec.output.length > 200 ? '...' : '') : null,
                startedAt: exec.startedAt ?? null,
                completedAt: exec.completedAt ?? null,
              })),
            };
          },
        });
      }

      if (isAgencyRuntimeCapabilityExposed('read_past_steps', completionMode)) {
        const readPastStepDefinition = getAgencyRuntimeCapability('read_past_steps');
        registerAgencyHelper({
          ...readPastStepDefinition,
          readOnly: true,
          execute: async (input) => {
            const { stepId, index } = (input ?? {}) as { stepId?: string; index?: number };
            const resolveExecutions = options.taskContext?.resolveStepExecutions;
            if (!resolveExecutions) return { success: false, isError: true, code: 'PAST_STEPS_UNAVAILABLE', error: 'No execution history available.' };
            const executions = await resolveExecutions();
            if (!executions.length) return { success: false, isError: true, code: 'PAST_STEPS_UNAVAILABLE', error: 'No station executions recorded.' };

            const execution = findPastStepExecution(executions, stepId, index);
            if (!execution) {
              return {
                success: false,
                isError: true,
                code: 'PAST_STEP_NOT_FOUND',
                error: `Execution not found for ${stepId ? `stepId=${stepId}` : `index=${index}`}`,
              };
            }
            return formatPastStepExecutionRecord(execution);
          },
        });
      }
    }

    const discoveryProgressiveNames = Array.from(new Set([...progressiveNames, ...agencyDiscoveryTools.keys()]));
    const baselineGuard = await this.createDirtyBaselineGuard(options);
    if (discoveryProgressiveNames.length > 0 || includeDiscoveryMcp || hasInitialProjectTools) {
      const staticCustomTools = new Map<string, ToolDefinition>([
        ...[...customDefinitions.values()].map((definition) => [definition.name, definition] as const),
        ...agencyDiscoveryTools.entries(),
      ]);
      if (options?.onDiscoveryCatalogTools) {
        const reportedCatalog: Array<{ name: string; group: string }> = [];
        for (const [name, definition] of loadedProjectTools?.tools ?? []) {
          if (definition.directExpose !== true) {
            reportedCatalog.push({ name, group: definition.group || 'project' });
          }
        }
        for (const [name, definition] of agencyDiscoveryTools) {
          if (name === 'send_task') continue;
          reportedCatalog.push({ name, group: definition.group || 'agency-runtime' });
        }
        for (const name of autoToolNames) {
          const def = this.toolRegistry?.get(name);
          if (def && def.directExpose !== true) {
            reportedCatalog.push({ name, group: def.group || 'system' });
          }
        }
        if (reportedCatalog.length > 0) options.onDiscoveryCatalogTools(reportedCatalog);
      }
      const resolveProjectTools = loadedProjectTools ? createProjectToolsResolver(options?.projectId, loadedProjectTools, isProjectToolAllowed) : undefined;
      const inferredActor = options?.actor ?? {
        kind: options?.hasParentConversation || (options?.currentDepth ?? 0) > 0 ? ('subagent' as const) : ('agent' as const),
        id: options?.agentId ?? 'anonymous',
        name: options?.agentName ?? 'agent',
        depth: options?.currentDepth ?? 0,
        ...(options?.subagentRole ? { role: options.subagentRole } : {}),
      };
      Object.assign(
        tools,
        (await this.discoveryBuilder.build(discoveryProgressiveNames, includeDiscoveryMcp ? permittedMcpNames : [], {
          executionScope: {
            projectId: options?.projectId,
            agentId: options?.agentId,
            agentName: options?.agentName ?? null,
            conversationId: options?.conversationId,
            taskId: options?.taskContext?.taskId,
            runId: options?.generationRunId ?? null,
            memoryPrincipal: options?.memoryPrincipal,
            activeModel: options?.activeModel ?? null,
            supportModel: options?.supportModel ?? null,
            agentModels: options?.agentCapabilityModels ?? null,
            actor: inferredActor,
            workspacePath: options?.workspaceCwd ?? null,
            resolveWorkspaceRoot: () => this.resolveTurnWorkspaceRoot(options),
            subagent: {
              discovery: options?.subagentDiscovery,
              currentDepth: options?.currentDepth,
              maxDepth: options?.maxDepth,
              role: options?.subagentRole,
              hasParentConversation: options?.hasParentConversation,
              generationRunId: options?.generationRunId,
            },
          },
          abortSignal: options?.abortSignal,
          permittedSkillRefs: options?.skillRefs ?? [],
          attachedSkills: options?.attachedSkills,
          subagentDiscovery: options?.subagentDiscovery,
          toolExecutionMode,
          customTools: staticCustomTools,
          resolveProjectTools,
          allowDynamicTool,
          transformToolArgs: (name, args) => this.applyProjectOutputFilters(name, args, options),
          wrapNestedToolExecute: this.createNestedCodeModeLifecycleWrapper(options, baselineGuard),
        })) as DomainToolSet,
      );
    }

    if (evalSandbox?.enabled) {
      for (const [name, definition] of Object.entries(tools)) {
        const check = assertEvalSandboxToolCallAllowed(evalSandbox, name, {});
        if (!check.allowed && !['run_command', 'run_shell', 'shell_exec', 'bash', 'terminal_exec'].includes(name.toLowerCase())) {
          if (name.toLowerCase().startsWith('mcp__') || name.toLowerCase().startsWith('work_browser_')) {
            delete tools[name];
            continue;
          }
        }
        const execute = definition.execute;
        if (!execute) continue;
        definition.execute = async (...args: any[]) => {
          const verdict = assertEvalSandboxToolCallAllowed(evalSandbox, name, args[0]);
          if (!verdict.allowed) {
            return { success: false, code: 'EVAL_SANDBOX_BLOCKED', error: verdict.reason };
          }
          return execute(...args);
        };
      }
    }
    this.logger.debug(`completed tools.length=${Object.keys(tools).length}`);
    if (curationAllowed) {
      // Discovery wrappers receive only the already-intersected builtin names;
      // MCP, skills, custom tools and background process wrappers stay absent.
      for (const name of Object.keys(tools))
        if (!curationAllowed.has(name) && !['list_tools', 'search_tools', 'execute_tools'].includes(name)) delete tools[name];
      for (const [name, definition] of Object.entries(tools)) {
        const execute = definition.execute;
        if (!execute) continue;
        definition.execute = async (...args: any[]) => {
          const operation = resolveCurationOperation(name, args[0]);
          // Discovery listing/search is read-only, but still requires a live authorized
          // task. Its catalog remains intersected with the original capabilities.
          await this.curationPolicy?.assertDispatch(options?.taskContext?.taskId, operation, options?.taskContext?.stepId ?? undefined);
          return execute(...args);
        };
      }
    }
    if (harness) {
      // Directly exposed tools do not go through the execute_tools argument transformer.
      for (const [name, definition] of Object.entries(tools)) {
        const execute = definition.execute;
        if (!execute || !name.includes('memor')) continue;
        definition.execute = (...args: Parameters<typeof execute>) => {
          assertStationMemoryScope(harness, name, args[0]);
          return execute(...args);
        };
      }
    }
    return this.withNativeLifecycle(wrapToolsWithDirtyBaselineGuard(tools, baselineGuard), options);
  }

  private async resolveTurnWorkspaceRoot(options?: ToolSetBuildOptions): Promise<string | null> {
    const remoteCheckout = await this.remoteGitBranches?.resolveActiveCheckoutPath({
      conversationId: options?.conversationId,
      taskId: options?.taskContext?.taskId,
    });
    if (remoteCheckout) return remoteCheckout;
    return options?.workspaceCwd?.trim() || null;
  }

  private async createDirtyBaselineGuard(options?: ToolSetBuildOptions): Promise<DirtyBaselineGuardContext | null> {
    const workspaceRoot = await this.resolveTurnWorkspaceRoot(options);
    if (!workspaceRoot) return null;
    if (promptExplicitlyAllowsRevert(readTurnUserPrompt(options))) return null;
    const baselineDirtyPaths = await captureWorkspaceDirtyBaseline(workspaceRoot);
    if (baselineDirtyPaths.size === 0) return null;
    return { workspaceRoot, baselineDirtyPaths, allowRevert: false };
  }

  private resolveNativeLifecycleContext(options?: ToolSetBuildOptions): NativeLifecycleContext | null {
    if (options?.toolLifecycleOwner === 'acp' || !this.moduleRef || !options?.generationRunId) return null;
    const sink = this.moduleRef.get(ScopedLifecycleSink, { strict: false });
    if (!sink) return null;
    const diagnostics = this.moduleRef.get(GenerationRunHookDiagnosticsService, { strict: false });
    return {
      sink,
      logger: this.logger,
      isAborted: () => Boolean(options.abortSignal?.aborted),
      recordFailure: () => {
        if (!options.abortSignal?.aborted) diagnostics?.recordToolError(options.generationRunId!);
      },
    };
  }

  private createNestedCodeModeLifecycleWrapper(
    options: ToolSetBuildOptions | undefined,
    baselineGuard: DirtyBaselineGuardContext | null,
  ):
    | ((
        name: string,
        args: Record<string, unknown>,
        execute: (effectiveArgs: Record<string, unknown>) => Promise<unknown>,
        abortSignal?: AbortSignal,
      ) => Promise<unknown>)
    | undefined {
    const lifecycleCtx = this.resolveNativeLifecycleContext(options);
    const evalSandbox = options?.evalSandbox?.enabled ? options.evalSandbox : null;
    if (!lifecycleCtx && !baselineGuard && !evalSandbox) return undefined;
    return (name, args, execute, abortSignal) => {
      const guardedExecute = (effectiveArgs: Record<string, unknown>): Promise<unknown> => {
        if (evalSandbox) {
          const verdict = assertEvalSandboxToolCallAllowed(evalSandbox, name, effectiveArgs);
          if (!verdict.allowed) {
            return Promise.resolve({ success: false, code: 'EVAL_SANDBOX_BLOCKED', error: verdict.reason });
          }
        }
        const refused = buildBaselineGuardRefusal(name, effectiveArgs, baselineGuard);
        return refused ? Promise.resolve(refused) : execute(effectiveArgs);
      };
      if (!lifecycleCtx || !options || nestedHookExecutionContext.getStore() === true || name === 'execute_tools' || name === 'execute_tool') {
        return guardedExecute(args);
      }
      const event = buildNativeToolLifecycleEvent(name, [args, { toolCallId: randomUUID() }], {
        ...options,
        abortSignal: abortSignal ?? options.abortSignal,
      });
      return executeAsyncWithLifecycle(lifecycleCtx, event, args, guardedExecute);
    };
  }

  private withNativeLifecycle(tools: DomainToolSet, options?: ToolSetBuildOptions): DomainToolSet {
    const lifecycleCtx = this.resolveNativeLifecycleContext(options);
    if (!lifecycleCtx || !options) return tools;
    for (const [name, definition] of Object.entries(tools)) {
      const execute = definition.execute;
      if (!execute) continue; // Declaration-only stream interceptors own their control flow.
      const eventFor = (args: any[]): NativeToolLifecycleEvent => buildNativeToolLifecycleEvent(name, args, options);
      const streamingWrapper = createStreamingLifecycleWrapper(name, execute, lifecycleCtx, eventFor);
      if (isAsyncGeneratorFunction(execute)) {
        definition.execute = streamingWrapper;
        continue;
      }
      const asyncWrapper = createAsyncLifecycleWrapper(name, execute, lifecycleCtx, eventFor);
      const isStreamingCall = (execute as { isStreamingCall?: (arg0: unknown) => boolean }).isStreamingCall;
      definition.execute =
        typeof isStreamingCall === 'function'
          ? (...args: any[]) => (isStreamingCall(args[0]) ? streamingWrapper(...args) : asyncWrapper(...args))
          : asyncWrapper;
    }
    return tools;
  }

  private buildAdvisorTools(
    advisorBindings: Record<
      string,
      {
        advisorAgentId: string;
        advisorName: string;
        advisorPolicy?: AdvisorPolicy | null;
      }
    >,
  ): DomainToolSet {
    const tools: DomainToolSet = {};
    for (const [toolName, binding] of Object.entries(advisorBindings)) {
      tools[toolName] = this.tool({
        description: `Agent: ${binding.advisorName}. ${resolveAdvisorPolicy(binding.advisorPolicy).purpose} Input: ${resolveAdvisorPolicy(binding.advisorPolicy).inputDescription} Expected: ${resolveAdvisorPolicy(binding.advisorPolicy).expectedOutput} Control: ${resolveAdvisorPolicy(binding.advisorPolicy).control}. Runs that agent's explicitly configured engine.`,
        inputSchema: this.jsonSchema<{ question: string; context?: string }>({
          type: 'object',
          properties: {
            question: {
              type: 'string',
              description: 'The full, self-contained question or request for the advisor, including all context and the expected form of the answer.',
            },
            context: {
              type: 'string',
              description: 'Optional extra background (code snippets, prior decisions, error output) to help the advisor answer accurately.',
            },
          },
          required: ['question'],
        }),
        // Declaration-only: advisor tools are intercepted in processStream (they run another LLM turn).
      } as never) as unknown as DomainToolSet[string];
    }
    return tools;
  }

  private createDefinitionLookup(): (name: string) => ToolDefinition | null | undefined {
    const registry = this.toolRegistry;
    return (name) => (typeof registry?.get === 'function' ? registry.get(name) : undefined);
  }

  private async loadInitialProjectDotAgentsTools(
    projectId: string | undefined,
    isAllowed: (name: string, definition: ToolDefinition) => boolean,
  ): Promise<LoadedProjectDotAgentsTools | null> {
    if (!projectId || !this.moduleRef) return null;
    try {
      const loader = this.moduleRef.get(DotAgentsToolLoaderService, { strict: false });
      if (typeof loader?.loadProjectToolDefinitionsIfChanged === 'function') {
        const loaded = await loader.loadProjectToolDefinitionsIfChanged(projectId);
        return { loader, tools: filterProjectToolsMap(loaded.tools, isAllowed), fingerprint: loaded.fingerprint };
      }
      if (typeof loader?.loadProjectToolDefinitions === 'function') {
        const tools = await loader.loadProjectToolDefinitions(projectId);
        return { loader, tools: filterProjectToolsMap(tools, isAllowed), fingerprint: undefined };
      }
    } catch {
      // DotAgentsToolLoaderService may be absent in isolated unit test modules.
    }
    return null;
  }

  private applyProjectOutputFilters(name: string, args: Record<string, unknown>, options?: ToolSetBuildOptions): Record<string, unknown> {
    assertStationMemoryScope(options?.stationHarness, name, args);
    delete args.__activeMemoryPrincipal;
    if ((CONVERSATION_MEMORY_TOOL_NAMES as readonly string[]).includes(name)) {
      args.__activeProjectId = options?.projectId ?? null;
      if (name.includes('memor')) args.__activeMemoryPrincipal = options?.memoryPrincipal ?? null;
    }
    if ((MEMORY_CURATION_WRITE_TOOL_NAMES as readonly string[]).includes(name)) args.__activeTaskId = options?.taskContext?.taskId ?? null;
    if (
      [
        'read_trigger_source',
        'read_curation_sources',
        'read_previous_chronicle',
        'publish_chronicle',
        'list_operational_memory_tools',
        'read_operational_memory',
        'list_investigative_memory_tools',
        'read_investigative_memory',
      ].includes(name)
    )
      args.__activeTaskId = options?.taskContext?.taskId ?? null;
    if (name === 'rename_current_conversation' || name === 'send_message_to_conversation') args.__activeConversationId = options?.conversationId ?? null;
    return args;
  }
}

type PastStepExecutionRecord = {
  stepId: string;
  stepName: string;
  agentName?: string | null;
  status: string;
  attempt?: number;
  input: unknown;
  output?: string | null;
  observations?: string | null;
  artifacts?: string[] | null;
  verification?: string | null;
  walkthrough?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  validation?: unknown;
};

function orNull<T>(value: T | null | undefined): T | null {
  return value ?? null;
}

function findPastStepExecution<T extends { stepId: string }>(executions: readonly T[], stepId?: string, index?: number): T | undefined {
  if (stepId) return executions.find((e) => e.stepId === stepId);
  if (index !== undefined && index >= 0 && index < executions.length) return executions[index];
  return undefined;
}

function buildOptionalPastStepMetadata(execution: PastStepExecutionRecord): Record<string, unknown> {
  const extras: Record<string, unknown> = {};
  if (execution.observations) extras.observations = execution.observations;
  if (execution.artifacts && execution.artifacts.length > 0) extras.artifacts = execution.artifacts;
  if (execution.verification) extras.verification = execution.verification;
  if (execution.walkthrough) extras.walkthrough = execution.walkthrough;
  return extras;
}

function formatPastStepExecutionRecord(execution: PastStepExecutionRecord) {
  return {
    stepId: execution.stepId,
    stepName: execution.stepName,
    agentName: orNull(execution.agentName),
    status: execution.status,
    attempt: execution.attempt ?? 1,
    input: execution.input,
    output: orNull(execution.output),
    ...buildOptionalPastStepMetadata(execution),
    startedAt: orNull(execution.startedAt),
    completedAt: orNull(execution.completedAt),
    validation: orNull(execution.validation),
  };
}

const EXECUTE_TOOL_ARG_KEYS = ['args', 'arguments', 'parameters'] as const;

type ProjectDotAgentsAccess = 'none' | 'read-only' | 'all';

type LoadedProjectDotAgentsTools = {
  loader: DotAgentsToolLoaderService;
  tools: Map<string, ToolDefinition>;
  fingerprint: string | null | undefined;
};

const READ_ONLY_TOOL_EXACT_NAMES = new Set([
  'file_read',
  'file_read_range',
  'file_list',
  'file_search',
  'file_stat',
  'file_diff',
  'dir_list',
  'read_file',
  'list_files',
  'search_code',
  'grep_search',
  'ast_grep',
  'extract_symbols',
  'class_diagram',
  'project_structure',
  'find_project_folders',
  'git_status',
  'git_diff',
  'git_log',
  'git_show',
  'git_blame',
  'git_branch_list',
  'git_tag_list',
  'web_search',
  'web_fetch',
  'document_read',
  'memory_retrieve',
  'memory_catalog',
  'memory_list',
  'memory_read',
  'memory_search',
  'memory_engine_read',
  'read_reassessment_record',
  'read_curation_sources',
  'read_previous_chronicle',
  'read_trigger_source',
  'list_operational_memory_tools',
  'read_operational_memory',
  'list_investigative_memory_tools',
  'read_investigative_memory',
  'search_skills',
  'read_skill',
  'list_skills',
  'list_guides',
  'search_guides',
  'read_guide',
  'list_recent_conversations',
  'search_conversations',
  'read_conversation_messages',
  'list_past_steps',
  'read_past_steps',
  'list_task_comments',
  'inspect_subagent_delivery',
]);

const READ_ONLY_TOOL_PREFIXES = ['list_', 'get_', 'read_', 'search_', 'inspect_', 'check_', 'query_', 'describe_', 'count_', 'find_'] as const;

function isKnownReadOnlyToolName(name: string): boolean {
  return READ_ONLY_TOOL_EXACT_NAMES.has(name) || READ_ONLY_TOOL_PREFIXES.some((prefix) => name.startsWith(prefix));
}

function isGrantedPermissionReadOnly(permission: ToolCallPermissionEntity, lookupDefinition: (name: string) => ToolDefinition | null | undefined): boolean {
  const tool = permission.tool;
  if (!tool?.name) return true;
  if (tool.kind === 'custom') return false;
  const readOnly = lookupDefinition(tool.name)?.readOnly;
  return readOnly !== undefined ? readOnly : isKnownReadOnlyToolName(tool.name);
}

function resolveProjectDotAgentsAccess(
  permissions: ToolCallPermissionEntity[],
  permittedNames: readonly string[],
  lookupDefinition: (name: string) => ToolDefinition | null | undefined,
): ProjectDotAgentsAccess {
  if (permittedNames.length === 0) return 'none';
  const permittedSet = new Set(permittedNames);
  const hasWriteCapability = permissions.some((permission) => {
    const isTool = !permission.kind || permission.kind === ToolCallPermissionKind.TOOL;
    const name = permission.tool?.name;
    if (!isTool || !name) return false;
    return permittedSet.has(name) && !isGrantedPermissionReadOnly(permission, lookupDefinition);
  });
  return hasWriteCapability ? 'all' : 'read-only';
}

function isProjectDotAgentsToolAllowed(
  name: string,
  definition: ToolDefinition,
  access: ProjectDotAgentsAccess,
  permittedNames: ReadonlySet<string>,
  curationAllowed: ReadonlySet<string> | null | undefined,
): boolean {
  if (curationAllowed && !curationAllowed.has(name)) return false;
  if (permittedNames.has(name)) return true;
  if (access === 'all') return true;
  if (access === 'read-only') return definition.readOnly === true;
  return false;
}

function filterProjectToolsMap(
  tools: Map<string, ToolDefinition>,
  isAllowed: (name: string, definition: ToolDefinition) => boolean,
): Map<string, ToolDefinition> {
  const filtered = new Map<string, ToolDefinition>();
  for (const [name, definition] of tools) {
    if (isAllowed(name, definition)) filtered.set(name, definition);
  }
  return filtered;
}

function createProjectToolsResolver(
  projectId: string | undefined,
  initial: LoadedProjectDotAgentsTools,
  isAllowed: (name: string, definition: ToolDefinition) => boolean,
): (() => Promise<Map<string, ToolDefinition>>) | undefined {
  if (!projectId) return undefined;
  let cachedProjectTools = initial.tools;
  let lastFingerprint = initial.fingerprint;
  let skipFirstRefresh = true;
  return async () => {
    if (skipFirstRefresh) {
      skipFirstRefresh = false;
      return cachedProjectTools;
    }
    if (typeof initial.loader.loadProjectToolDefinitionsIfChanged === 'function') {
      const next = await initial.loader.loadProjectToolDefinitionsIfChanged(projectId, lastFingerprint);
      if (next.changed) {
        cachedProjectTools = filterProjectToolsMap(next.tools, isAllowed);
        lastFingerprint = next.fingerprint;
      }
      return cachedProjectTools;
    }
    cachedProjectTools = filterProjectToolsMap(await initial.loader.loadProjectToolDefinitions(projectId), isAllowed);
    return cachedProjectTools;
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isCodeModeExecuteToolsInput(raw: Record<string, unknown>): boolean {
  return isExecuteToolsCodeModeInput(raw);
}

function isSingleToolExecuteEnvelope(name: string, raw: unknown): raw is Record<string, unknown> {
  if (!isPlainRecord(raw)) return false;
  if (name === 'execute_tools') return !isCodeModeExecuteToolsInput(raw) && typeof raw.name === 'string' && raw.name.trim().length > 0;
  if (name === 'execute_tool') return typeof raw.name === 'string' && raw.name.trim().length > 0;
  return false;
}

function readWrappedToolName(arg0: unknown): string {
  return isPlainRecord(arg0) && typeof arg0.name === 'string' ? arg0.name : '';
}

function resolveExecuteToolsCurationOperation(arg0: unknown): string {
  if (!isPlainRecord(arg0)) return '';
  if (arg0.code_mode === true || typeof arg0.code === 'string') return 'code_mode';
  return typeof arg0.name === 'string' ? arg0.name : '';
}

function resolveCurationOperation(name: string, arg0: unknown): string {
  if (name === 'list_tools' || name === 'search_tools') return 'read_trigger_source';
  if (name === 'execute_tools') return resolveExecuteToolsCurationOperation(arg0);
  if (name === 'execute_tool') return readWrappedToolName(arg0);
  return name;
}

function unwrapExecuteToolInput(raw: Record<string, unknown>): Record<string, unknown> {
  for (const key of EXECUTE_TOOL_ARG_KEYS) {
    if (isPlainRecord(raw[key])) return raw[key];
  }
  const { name: _name, args: _args, arguments: _arguments, parameters: _parameters, blocking: _blocking, code_mode: _codeMode, ...rest } = raw;
  return rest;
}

function rewrapExecuteToolInput(raw: Record<string, unknown>, patched: Record<string, unknown>): Record<string, unknown> {
  const targetKey = EXECUTE_TOOL_ARG_KEYS.find((key) => isPlainRecord(raw[key])) ?? 'args';
  const next: Record<string, unknown> = { name: raw.name };
  if ('blocking' in raw) next.blocking = raw.blocking;
  next[targetKey] = patched;
  return next;
}

type NativeToolLifecycleEvent = {
  boundary: 'tool';
  phase: 'before';
  operationId: string;
  runId: string | undefined;
  planRevision: number;
  projectId: string | undefined;
  agentId: string | undefined;
  agentName: string | undefined;
  agentModels: import('@/shared/models/capability-defaults.schema').AgentCapabilityModelsConfig | null | undefined;
  activeModel: import('@/server/shared/types/ai-provider.type').AiModelConfig | null | undefined;
  supportModel: import('@/server/shared/types/ai-provider.type').AiModelConfig | null | undefined;
  signal: AbortSignal | undefined;
  conversationId: string | undefined;
  taskId: string | undefined;
  toolName: string;
};

type NativeLifecycleContext = {
  sink: ScopedLifecycleSink;
  logger: PinoLogger;
  isAborted: () => boolean;
  recordFailure: () => void;
};

function buildNativeToolLifecycleEvent(name: string, args: any[], options: ToolSetBuildOptions): NativeToolLifecycleEvent {
  const toolName = isSingleToolExecuteEnvelope(name, args[0]) ? (args[0].name as string) : name;
  return {
    boundary: 'tool',
    phase: 'before',
    operationId: args[1]?.toolCallId ?? randomUUID(),
    runId: options.generationRunId,
    planRevision: 0,
    projectId: options.projectId,
    agentId: options.agentId,
    agentName: options.agentName ?? undefined,
    agentModels: options.agentCapabilityModels ?? null,
    activeModel: options.activeModel ?? null,
    supportModel: options.supportModel ?? null,
    signal: options.abortSignal,
    conversationId: options.conversationId,
    taskId: options.taskContext?.taskId,
    toolName,
  };
}

function unwrapLifecycleToolInput(name: string, raw: unknown): Record<string, unknown> {
  if (!isPlainRecord(raw)) return {};
  return isSingleToolExecuteEnvelope(name, raw) ? unwrapExecuteToolInput(raw) : raw;
}

function rewrapLifecycleToolInput(name: string, raw: unknown, patched: unknown): unknown {
  if (!isPlainRecord(patched)) return raw;
  return isSingleToolExecuteEnvelope(name, raw) ? rewrapExecuteToolInput(raw, patched) : patched;
}

function buildBlockedHookResult(beforeState: Record<string, unknown>): Record<string, unknown> | null {
  if (!beforeState.toolBlocked || typeof beforeState.toolBlocked !== 'object') return null;
  const blocked = beforeState.toolBlocked as { reason?: string; hookRef?: string };
  const injectedEntries = collectInjectedContextEntries([beforeState]);
  const injectedMemoryContext = injectedEntries.length > 0 ? injectedEntries.join('\n\n') : undefined;
  return {
    success: false,
    code: 'HOOK_BLOCKED',
    error: blocked.reason ?? 'Tool execution blocked by lifecycle hook',
    ...(blocked.hookRef ? { hookRef: blocked.hookRef } : {}),
    ...(injectedMemoryContext ? { injectedMemoryContext } : {}),
  };
}

const nestedHookExecutionContext = new AsyncLocalStorage<boolean>();

function runLifecycleSink(
  ctx: NativeLifecycleContext,
  event: Parameters<ScopedLifecycleSink['execute']>[0],
  state: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return nestedHookExecutionContext.run(true, () => ctx.sink.execute(event, state));
}

function isPreliminaryStreamingItem(item: unknown): boolean {
  if (!isPlainRecord(item)) return false;
  return 'codeModeEvent' in item || 'subagentEvent' in item || (item.entity === 'line_run' && item.action === 'progress');
}

function collectInjectedContextEntries(states: ReadonlyArray<Record<string, unknown> | undefined>): string[] {
  const collected: string[] = [];
  for (const state of states) {
    if (!state || !Array.isArray(state.dotAgentsAppendedContext)) continue;
    for (const entry of state.dotAgentsAppendedContext as Array<{ section?: string; content?: string }>) {
      if (typeof entry?.content === 'string' && entry.content.trim().length > 0) {
        collected.push(entry.content.trim());
      }
    }
  }
  return collected;
}

function attachLifecycleInjectedContext(states: ReadonlyArray<Record<string, unknown> | undefined>, toolResult: unknown): unknown {
  const entries = collectInjectedContextEntries(states);
  if (entries.length === 0) return toolResult;
  const injected = entries.join('\n\n');
  if (typeof toolResult === 'string') return `${injected}\n\n${toolResult}`;
  if (isPlainRecord(toolResult)) return { ...toolResult, injectedMemoryContext: injected };
  return { output: toolResult, injectedMemoryContext: injected };
}

function extractLifecycleHookOutput(afterState: Record<string, unknown>, fallback: unknown): unknown {
  const output = afterState.toolOutput;
  if (output === undefined) return fallback;
  if (isPlainRecord(output) && 'output' in output && Object.keys(output).length === 1) {
    return output.output;
  }
  return output;
}

function toLifecycleToolError(error: unknown): { code?: string; message: string } {
  const code = isPlainRecord(error) && typeof error.code === 'string' ? error.code : undefined;
  return {
    ...(code ? { code } : {}),
    message: error instanceof Error ? error.message : String(error),
  };
}

function buildAfterLifecyclePayload(
  toolInput: Record<string, unknown>,
  result: unknown,
  failureCode: string | null,
  includeErrorDetail: boolean,
): Record<string, unknown> {
  if (!failureCode || !includeErrorDetail) return { toolInput, toolOutput: { output: result } };
  const message = String((result as { error?: unknown })?.error ?? 'Tool execution failed');
  return { toolInput, toolOutput: { output: result }, toolError: { code: failureCode, message } };
}

async function drainAsyncToolOutput(raw: unknown): Promise<unknown> {
  if (!isAsyncIterable(raw)) return raw;
  const iterator = raw[Symbol.asyncIterator]();
  let lastChunk: unknown;
  for (let step = await iterator.next(); !step.done; step = await iterator.next()) {
    lastChunk = step.value;
  }
  return lastChunk;
}

async function finalizeLifecycleToolResult(
  ctx: NativeLifecycleContext,
  event: NativeToolLifecycleEvent,
  toolInput: Record<string, unknown>,
  result: unknown,
  includeErrorDetail: boolean,
  onErrorPhaseStarted: () => void,
): Promise<{ failed: boolean; output: unknown; afterState: Record<string, unknown> }> {
  const failureCode = toolExecutionFailureCode(result);
  const failed = failureCode !== null;
  if (failed) {
    onErrorPhaseStarted();
    ctx.recordFailure();
  }
  const statusPatch = failed ? { phase: 'error' as const, toolStatus: 'error' as const } : { phase: 'after' as const, toolStatus: 'success' as const };
  const after = await runLifecycleSink(ctx, { ...event, ...statusPatch }, buildAfterLifecyclePayload(toolInput, result, failureCode, includeErrorDetail));
  return { failed, output: extractLifecycleHookOutput(after, result), afterState: after };
}

async function handleLifecycleToolException(
  ctx: NativeLifecycleContext,
  event: NativeToolLifecycleEvent,
  toolInput: Record<string, unknown>,
  error: unknown,
  errorPhaseEmitted: boolean,
): Promise<{ recovered: boolean; output: unknown }> {
  if (errorPhaseEmitted) return { recovered: false, output: undefined };
  ctx.recordFailure();
  try {
    const phase = ctx.isAborted() ? 'cancel' : 'error';
    const afterError = await runLifecycleSink(ctx, { ...event, phase, toolStatus: 'error' }, { toolInput, toolError: toLifecycleToolError(error) });
    if (afterError.toolRecovered && afterError.toolOutput !== undefined) {
      return { recovered: true, output: extractLifecycleHookOutput(afterError, undefined) };
    }
  } catch {
    ctx.logger.warn('Unable to complete tool failure hook');
  }
  return { recovered: false, output: undefined };
}

async function executeAsyncWithLifecycle(
  ctx: NativeLifecycleContext,
  event: NativeToolLifecycleEvent,
  lifecycleInput: Record<string, unknown>,
  runTool: (effectiveInput: Record<string, unknown>) => Promise<unknown>,
): Promise<unknown> {
  let errorPhaseEmitted = false;
  try {
    const before = await runLifecycleSink(ctx, event, { toolInput: lifecycleInput });
    const blockedResult = buildBlockedHookResult(before);
    if (blockedResult) return blockedResult;
    const effectiveInput = isPlainRecord(before.toolInput) ? before.toolInput : lifecycleInput;
    const result = await drainAsyncToolOutput(await runTool(effectiveInput));
    const outcome = await finalizeLifecycleToolResult(ctx, event, effectiveInput, result, true, () => {
      errorPhaseEmitted = true;
    });
    errorPhaseEmitted ||= outcome.failed;
    return attachLifecycleInjectedContext([before, outcome.afterState], outcome.output);
  } catch (error) {
    const recovery = await handleLifecycleToolException(ctx, event, lifecycleInput, error, errorPhaseEmitted);
    if (recovery.recovered) return recovery.output;
    throw error;
  }
}

async function* forwardStreamWithTerminalSlot(stream: unknown): AsyncGenerator<unknown, { hasPending: boolean; pending: unknown }, unknown> {
  if (!isAsyncIterable(stream)) {
    return { hasPending: true, pending: await stream };
  }
  let hasPending = false;
  let pending: unknown;
  for await (const item of stream) {
    if (isPreliminaryStreamingItem(item)) {
      yield item;
      continue;
    }
    if (hasPending) yield pending;
    pending = item;
    hasPending = true;
  }
  return { hasPending, pending };
}

function createStreamingLifecycleWrapper(
  name: string,
  execute: (...args: any[]) => unknown,
  ctx: NativeLifecycleContext,
  eventFor: (args: any[]) => NativeToolLifecycleEvent,
) {
  return async function* (...args: any[]) {
    const event = eventFor(args);
    const lifecycleInput = unwrapLifecycleToolInput(name, args[0]);
    let errorPhaseEmitted = false;
    try {
      const before = await runLifecycleSink(ctx, event, { toolInput: lifecycleInput });
      const blockedResult = buildBlockedHookResult(before);
      if (blockedResult) {
        yield blockedResult;
        return;
      }
      const effectiveArg0 = rewrapLifecycleToolInput(name, args[0], before.toolInput);
      const { hasPending, pending } = yield* forwardStreamWithTerminalSlot(execute(effectiveArg0, ...args.slice(1)));
      const outcome = await finalizeLifecycleToolResult(ctx, event, unwrapLifecycleToolInput(name, effectiveArg0), pending, true, () => {
        errorPhaseEmitted = true;
      });
      errorPhaseEmitted ||= outcome.failed;
      const finalOutput = attachLifecycleInjectedContext([before, outcome.afterState], outcome.output);
      if (hasPending || finalOutput !== undefined) {
        yield finalOutput;
      }
    } catch (error) {
      const recovery = await handleLifecycleToolException(ctx, event, lifecycleInput, error, errorPhaseEmitted);
      if (recovery.recovered) {
        yield recovery.output;
        return;
      }
      throw error;
    }
  };
}

function createAsyncLifecycleWrapper(
  name: string,
  execute: (...args: any[]) => unknown,
  ctx: NativeLifecycleContext,
  eventFor: (args: any[]) => NativeToolLifecycleEvent,
) {
  return async (...args: any[]) => {
    const event = eventFor(args);
    const lifecycleInput = unwrapLifecycleToolInput(name, args[0]);
    return executeAsyncWithLifecycle(ctx, event, lifecycleInput, async (effectiveInput) => {
      const effectiveArg0 = rewrapLifecycleToolInput(name, args[0], effectiveInput);
      return execute(effectiveArg0, ...args.slice(1));
    });
  };
}

type DirtyBaselineGuardContext = {
  workspaceRoot: string;
  baselineDirtyPaths: ReadonlySet<string>;
  allowRevert: boolean;
};

function readTurnUserPrompt(options?: ToolSetBuildOptions): string | undefined {
  const candidate = (options as (ToolSetBuildOptions & { userPrompt?: unknown }) | undefined)?.userPrompt;
  return typeof candidate === 'string' ? candidate : undefined;
}

function buildBaselineGuardRefusal(toolName: string, args: Record<string, unknown>, guard: DirtyBaselineGuardContext | null): Record<string, unknown> | null {
  if (!guard) return null;
  const message = checkDirtyBaselineViolation({
    toolName,
    args,
    baselineDirtyPaths: guard.baselineDirtyPaths,
    workspaceRoot: guard.workspaceRoot,
    allowRevert: guard.allowRevert,
  });
  return message ? { success: false, code: 'WORKSPACE_BASELINE_GUARD', error: message } : null;
}

function unwrapBaselineToolTarget(name: string, rawArg: unknown): { toolName: string; toolArgs: Record<string, unknown> } | null {
  if (!isPlainRecord(rawArg)) return { toolName: name, toolArgs: {} };
  if (name === 'execute_tools' && isCodeModeExecuteToolsInput(rawArg)) return null;
  let currentName = name;
  let currentRaw: Record<string, unknown> = rawArg;
  for (let depth = 0; depth < 2; depth += 1) {
    if (!isSingleToolExecuteEnvelope(currentName, currentRaw)) break;
    currentName = String(currentRaw.name);
    currentRaw = unwrapExecuteToolInput(currentRaw);
  }
  return { toolName: currentName, toolArgs: currentRaw };
}

function wrapSingleToolWithBaselineGuard(
  name: string,
  execute: (...args: unknown[]) => unknown,
  guard: DirtyBaselineGuardContext,
): (...args: unknown[]) => unknown {
  const isStreamingCall = (execute as { isStreamingCall?: (arg0: unknown) => boolean }).isStreamingCall;
  const isGenerator = isAsyncGeneratorFunction(execute);
  const wrapped = (...args: unknown[]) => {
    const target = unwrapBaselineToolTarget(name, args[0]);
    const refused = target ? buildBaselineGuardRefusal(target.toolName, target.toolArgs, guard) : null;
    if (!refused) return execute(...args);
    if (isGenerator || isStreamingCall?.(args[0])) {
      return (async function* () {
        yield refused;
      })();
    }
    return Promise.resolve(refused);
  };
  return typeof isStreamingCall === 'function' ? Object.assign(wrapped, { isStreamingCall }) : wrapped;
}

function wrapToolsWithDirtyBaselineGuard(tools: DomainToolSet, guard: DirtyBaselineGuardContext | null): DomainToolSet {
  if (!guard) return tools;
  for (const [name, definition] of Object.entries(tools)) {
    if (!definition.execute) continue;
    definition.execute = wrapSingleToolWithBaselineGuard(name, definition.execute, guard);
  }
  return tools;
}
