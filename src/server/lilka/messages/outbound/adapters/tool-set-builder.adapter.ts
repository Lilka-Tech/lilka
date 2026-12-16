import { randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import type { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { resolveAgentCapabilityMode } from '@/server/lilka/agents/domain/services/agent-capability-mode.policy';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { CurationTaskToolPolicyService } from '@/server/lilka/memories/domain/services/curation-task-tool-policy.service';
import { RemoteGitBranchService } from '@/server/lilka/projects/remote-branches/domain/services/remote-git-branch.service';
import { TaskCommentService } from '@/server/lilka/task-comments/domain/services/task-comment.service';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { DiscoveryToolSetBuilder } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import { getAgencyRuntimeCapability, isAgencyRuntimeCapabilityExposed } from '@/server/lilka/tools/outbound/descriptors/runtime-capability.descriptors';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { isAsyncGeneratorFunction } from '@/server/shared/helpers/async-iterable.helper';
import { toolExecutionFailureCode } from '@/server/shared/helpers/tool-execution-outcome';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { type AdvisorPolicy, resolveAdvisorPolicy } from '@/server/shared/types/advisor-policy';
import type { DomainToolSet, ToolSetBuildOptions } from '@/server/shared/types/message-generation.type';
import { ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import { GenerationRunHookDiagnosticsService } from '../../domain/services/generation-run-hook-diagnostics.service';
import { validateSendTaskRoute } from '../../domain/services/send-task-route-validation';
import { ToolSetBuilderService } from '../../domain/services/tool-set-builder.service';
import { validateAgentHarnessCapabilities } from './agent-harness-capabilities';

const CONVERSATION_MEMORY_TOOL_NAMES = [
  'configure_chronicle_runtime',
  'memory_engine_read',
  'memory_engine_create_draft',
  'memory_engine_update_draft',
  'memory_engine_evaluate',
  'memory_engine_propose_activation',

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
  'query_memories',
  'search_memories',
  'create_memory',
  'update_memory',
  'delete_memory',
  'query_memory_profiles',
  'update_memory_profile',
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
  ) {}

  async buildToolSet(initialPermissions: ToolCallPermissionEntity[], initialOptions?: ToolSetBuildOptions): Promise<DomainToolSet> {
    let options: ToolSetBuildOptions | undefined = initialOptions;

    let permissions: ToolCallPermissionEntity[] = initialPermissions;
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
    const skillNames = this.domainService.extractSkillAccessNames(options);
    validateAgentHarnessCapabilities({
      capabilities: options?.engineCapabilities,
      modes: { tool: toolUseMode, skill: skillUseMode, mcp: mcpUseMode },
      hasAuthorizedCapabilities: permittedNames.length > 0 || permittedMcpNames.length > 0 || skillNames.length > 0,
    });
    const progressiveNames = [...permittedNames, ...skillNames];

    const tools: DomainToolSet = {};

    // Synthetic per-advisor tools (`ask_advisor_<slug>`) are declaration-only and intercepted in
    // the generation stream.
    if (options?.advisorBindings) {
      Object.assign(tools, this.buildAdvisorTools(options.advisorBindings));
    }

    if (options?.taskContext?.agencyId) {
      const completionMode =
        options.taskContext.completionMode ??
        (options.taskContext.terminalStep ? 'task_terminal' : options.taskContext.canExitSubagency ? 'subagency_terminal' : 'handoff');
      const finalStepId = options.taskContext.finalStepId ?? null;
      const failStepId = options.taskContext.failStepId ?? null;
      const sendTaskDefinition = getAgencyRuntimeCapability('send_task');
      const exposeSendTask = isAgencyRuntimeCapabilityExposed('send_task', completionMode);
      if (exposeSendTask)
        tools.send_task = this.tool({
          description: sendTaskDefinition.description,
          inputSchema: this.jsonSchema<{
            instruction: string;
            targetStepId: string;
            label?: 'cancelado' | 'concluído' | 'falha';
          }>(sendTaskDefinition.parametersSchema),
          execute: async ({ instruction, targetStepId, label }) => {
            const validation = validateSendTaskRoute({
              completionMode,
              finalStepId,
              failStepId,
              allowedNextStepIds: options.taskContext?.allowedNextStepIds,
              targetStepId,
              label: label ?? null,
              catalog: options.taskContext?.stepCatalog ?? [
                ...(finalStepId ? [{ id: finalStepId, name: 'Finalizado' }] : []),
                ...(failStepId ? [{ id: failStepId, name: 'Falha' }] : []),
              ],
            });
            if (!validation.success) {
              return {
                success: false,
                code: validation.code,
                error: validation.error,
                nextStep: validation.nextStep,
              };
            }
            return {
              success: true,
              targetStepId: validation.resolvedStepId,
              label: label ?? null,
              instructionPreview: instruction.slice(0, 120),
            };
          },
        }) as unknown as DomainToolSet[string];

      if (isAgencyRuntimeCapabilityExposed('post_task_comment', completionMode)) {
        const postTaskCommentDefinition = getAgencyRuntimeCapability('post_task_comment');
        tools.post_task_comment = this.tool({
          description: postTaskCommentDefinition.description,
          inputSchema: this.jsonSchema<{
            body: string;
            evidence?: Array<{
              kind: 'message' | 'trace_event' | 'tool_event' | 'file' | 'revision' | 'comment';
              ref: string;
              label?: string;
            }>;
          }>(postTaskCommentDefinition.parametersSchema),
          execute: async ({ body, evidence }) => {
            if (!this.taskComments)
              return {
                success: false,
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
        }) as unknown as DomainToolSet[string];
      }

      if (isAgencyRuntimeCapabilityExposed('list_task_comments', completionMode)) {
        const listTaskCommentsDefinition = getAgencyRuntimeCapability('list_task_comments');
        tools.list_task_comments = this.tool({
          description: listTaskCommentsDefinition.description,
          inputSchema: this.jsonSchema<{
            stepId?: string;
            attempt?: number;
            cursor?: string;
            limit?: number;
          }>(listTaskCommentsDefinition.parametersSchema),
          execute: async ({ stepId, attempt, cursor, limit }) => {
            if (!this.taskComments)
              return {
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
        }) as unknown as DomainToolSet[string];
      }

      if (isAgencyRuntimeCapabilityExposed('list_past_steps', completionMode)) {
        const listPastStepsDefinition = getAgencyRuntimeCapability('list_past_steps');
        tools.list_past_steps = this.tool({
          description: listPastStepsDefinition.description,
          inputSchema: this.jsonSchema<Record<string, never>>(listPastStepsDefinition.parametersSchema),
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
        }) as unknown as DomainToolSet[string];
      }

      if (isAgencyRuntimeCapabilityExposed('read_past_steps', completionMode)) {
        const readPastStepDefinition = getAgencyRuntimeCapability('read_past_steps');
        tools.read_past_steps = this.tool({
          description: readPastStepDefinition.description,
          inputSchema: this.jsonSchema<{ stepId?: string; index?: number }>(readPastStepDefinition.parametersSchema),
          execute: async ({ stepId, index }) => {
            const resolveExecutions = options.taskContext?.resolveStepExecutions;
            if (!resolveExecutions) return { error: 'No execution history available.' };
            const executions = await resolveExecutions();
            if (!executions.length) return { error: 'No station executions recorded.' };

            let execution: (typeof executions)[number] | undefined;
            if (stepId) {
              execution = executions.find((e) => e.stepId === stepId);
            } else if (index !== undefined && index >= 0 && index < executions.length) {
              execution = executions[index];
            }

            if (!execution)
              return {
                error: `Execution not found for ${stepId ? `stepId=${stepId}` : `index=${index}`}`,
              };

            return {
              stepId: execution.stepId,
              stepName: execution.stepName,
              agentName: execution.agentName ?? null,
              status: execution.status,
              attempt: execution.attempt ?? 1,
              input: execution.input,
              output: execution.output ?? null,
              startedAt: execution.startedAt ?? null,
              completedAt: execution.completedAt ?? null,
              validation: execution.validation ?? null,
            };
          },
        }) as unknown as DomainToolSet[string];
      }
    }

    const includeDiscoveryMcp = permittedMcpNames.length > 0;
    let projectDotAgentsTools: Map<string, ToolDefinition> | undefined;
    if (options?.projectId && this.moduleRef) {
      try {
        const loader = this.moduleRef.get(DotAgentsToolLoaderService, { strict: false });
        if (typeof loader?.loadProjectToolDefinitions === 'function') {
          projectDotAgentsTools = await loader.loadProjectToolDefinitions(options.projectId);
        }
      } catch {
        // DotAgentsToolLoaderService may be absent in isolated unit test modules.
      }
    }
    const effectiveProgressiveNames = [...progressiveNames];
    if (projectDotAgentsTools) {
      for (const name of projectDotAgentsTools.keys()) {
        // Trusted project `.agents/tools/*.ts` tools are loaded only after project trust
        // verification; expose them to project runs even before a DB ToolEntity row exists
        // (while still honoring curation-task allowlists when active).
        const allowedByCuration = !curationAllowed || curationAllowed.has(name);
        if (allowedByCuration && !effectiveProgressiveNames.includes(name)) {
          effectiveProgressiveNames.push(name);
        }
      }
    }
    if (effectiveProgressiveNames.length > 0 || includeDiscoveryMcp) {
      const customTools = new Map([...customDefinitions.values()].map((definition) => [definition.name, definition]));
      if (projectDotAgentsTools) {
        for (const [name, definition] of projectDotAgentsTools) {
          customTools.set(name, definition);
        }
      }
      const inferredActor = options?.actor ?? {
        kind: options?.hasParentConversation || (options?.currentDepth ?? 0) > 0 ? ('subagent' as const) : ('agent' as const),
        id: options?.agentId ?? 'anonymous',
        name: options?.agentName ?? 'agent',
        depth: options?.currentDepth ?? 0,
        ...(options?.subagentRole ? { role: options.subagentRole } : {}),
      };
      Object.assign(
        tools,
        (await this.discoveryBuilder.build(effectiveProgressiveNames, includeDiscoveryMcp ? permittedMcpNames : [], {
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
            actor: inferredActor,
            workspacePath: options?.workspaceCwd ?? null,
            resolveWorkspaceRoot: async () => {
              const remoteCheckout = await this.remoteGitBranches?.resolveActiveCheckoutPath({
                conversationId: options?.conversationId,
                taskId: options?.taskContext?.taskId,
              });
              if (remoteCheckout) return remoteCheckout;
              return options?.workspaceCwd?.trim() || null;
            },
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
          customTools,
          transformToolArgs: (name, args) => this.applyProjectOutputFilters(name, args, options),
        })) as DomainToolSet,
      );
    }

    this.logger.debug(`completed tools.length=${Object.keys(tools).length}`);
    if (curationAllowed) {
      // Discovery wrappers receive only the already-intersected builtin names;
      // MCP, skills, custom tools and background process wrappers stay absent.
      for (const name of Object.keys(tools)) if (!curationAllowed.has(name) && !['search_tools', 'execute_tool'].includes(name)) delete tools[name];
      for (const [name, definition] of Object.entries(tools)) {
        const execute = definition.execute;
        if (!execute) continue;
        definition.execute = async (...args: any[]) => {
          const operation = name === 'execute_tool' ? args[0]?.name : name;
          // Discovery search is read-only, but still requires a live authorized
          // task. Its catalog remains intersected with the original capabilities.
          await this.curationPolicy?.assertDispatch(
            options?.taskContext?.taskId,
            name === 'search_tools' ? 'read_trigger_source' : operation,
            options?.taskContext?.stepId ?? undefined,
          );
          return execute(...args);
        };
      }
    }
    return this.withNativeLifecycle(tools, options);
  }

  private withNativeLifecycle(tools: DomainToolSet, options?: ToolSetBuildOptions): DomainToolSet {
    if (options?.toolLifecycleOwner === 'acp' || !this.moduleRef || !options?.generationRunId) return tools;
    const sink = this.moduleRef.get(ScopedLifecycleSink, { strict: false });
    if (!sink) return tools;
    const diagnostics = this.moduleRef.get(GenerationRunHookDiagnosticsService, { strict: false });
    for (const [name, definition] of Object.entries(tools)) {
      const execute = definition.execute;
      if (!execute) continue; // Declaration-only stream interceptors own their control flow.
      const eventFor = (args: any[]) => ({
        boundary: 'tool' as const,
        phase: 'before' as const,
        operationId: args[1]?.toolCallId ?? randomUUID(),
        runId: options.generationRunId,
        planRevision: 0,
        projectId: options.projectId,
        agentId: options.agentId,
        signal: options.abortSignal,
        conversationId: options.conversationId,
        taskId: options.taskContext?.taskId,
        toolName: name === 'execute_tool' && typeof args[0]?.name === 'string' ? args[0].name : name,
      });
      const recordFailure = () => {
        if (!options.abortSignal?.aborted) diagnostics?.recordToolError(options.generationRunId!);
      };
      const unwrapInput = (raw: unknown): Record<string, unknown> => {
        if (name === 'execute_tool' && raw && typeof raw === 'object' && !Array.isArray(raw)) {
          const inner = (raw as { arguments?: unknown }).arguments;
          if (inner && typeof inner === 'object' && !Array.isArray(inner)) return inner as Record<string, unknown>;
        }
        return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
      };
      const rewrapInput = (raw: unknown, patched: unknown): unknown => {
        if (!patched || typeof patched !== 'object' || Array.isArray(patched)) return raw;
        if (name === 'execute_tool' && raw && typeof raw === 'object' && !Array.isArray(raw)) {
          return { ...(raw as Record<string, unknown>), arguments: patched };
        }
        return patched;
      };
      const buildBlockedResult = (beforeState: Record<string, unknown>): Record<string, unknown> | null => {
        if (!beforeState.toolBlocked || typeof beforeState.toolBlocked !== 'object') return null;
        const blocked = beforeState.toolBlocked as { reason?: string; hookRef?: string };
        return {
          success: false,
          code: 'HOOK_BLOCKED',
          error: blocked.reason ?? 'Tool execution blocked by lifecycle hook',
          ...(blocked.hookRef ? { hookRef: blocked.hookRef } : {}),
        };
      };
      const extractHookOutput = (afterState: Record<string, unknown>, fallback: unknown): unknown => {
        if (afterState.toolOutput === undefined) return fallback;
        if (
          afterState.toolOutput &&
          typeof afterState.toolOutput === 'object' &&
          !Array.isArray(afterState.toolOutput) &&
          'output' in (afterState.toolOutput as Record<string, unknown>) &&
          Object.keys(afterState.toolOutput as Record<string, unknown>).length === 1
        ) {
          return (afterState.toolOutput as { output: unknown }).output;
        }
        return afterState.toolOutput;
      };
      const toToolError = (error: unknown): { code?: string; message: string } => ({
        ...(error && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string' ? { code: (error as { code: string }).code } : {}),
        message: error instanceof Error ? error.message : String(error),
      });
      if (isAsyncGeneratorFunction(execute)) {
        const generator = execute as (...args: any[]) => AsyncGenerator<unknown>;
        const logger = this.logger;
        definition.execute = async function* (...args: any[]) {
          const event = eventFor(args);
          const lifecycleInput = unwrapInput(args[0]);
          let errorPhaseEmitted = false;
          let last: unknown;
          try {
            const before = await sink.execute(event, { toolInput: lifecycleInput });
            const blockedResult = buildBlockedResult(before);
            if (blockedResult) {
              yield blockedResult;
              return;
            }
            const effectiveArg0 = rewrapInput(args[0], before.toolInput);
            const stream = generator(effectiveArg0, ...args.slice(1));
            for await (const item of stream) {
              last = item;
              yield item;
            }
            const failed = toolExecutionFailureCode(last) !== null;
            errorPhaseEmitted = failed;
            if (failed) recordFailure();
            await sink.execute(
              { ...event, phase: failed ? 'error' : 'after', toolStatus: failed ? 'error' : 'success' },
              { toolInput: unwrapInput(effectiveArg0), toolOutput: { output: last } },
            );
          } catch (error) {
            if (!errorPhaseEmitted) {
              recordFailure();
              try {
                const afterError = await sink.execute(
                  { ...event, phase: options.abortSignal?.aborted ? 'cancel' : 'error', toolStatus: 'error' },
                  { toolInput: lifecycleInput, toolError: toToolError(error) },
                );
                if (afterError.toolRecovered && afterError.toolOutput !== undefined) {
                  yield extractHookOutput(afterError, undefined);
                  return;
                }
              } catch {
                logger.warn('Unable to complete tool failure hook');
              }
            }
            throw error;
          }
        };
        continue;
      }
      definition.execute = async (...args: any[]) => {
        const event = eventFor(args);
        const lifecycleInput = unwrapInput(args[0]);
        let errorPhaseEmitted = false;
        try {
          const before = await sink.execute(event, { toolInput: lifecycleInput });
          const blockedResult = buildBlockedResult(before);
          if (blockedResult) return blockedResult;
          const effectiveArg0 = rewrapInput(args[0], before.toolInput);
          const result = await execute(effectiveArg0, ...args.slice(1));
          const failed = toolExecutionFailureCode(result) !== null;
          errorPhaseEmitted = failed;
          if (failed) recordFailure();
          const after = await sink.execute(
            { ...event, phase: failed ? 'error' : 'after', toolStatus: failed ? 'error' : 'success' },
            {
              toolInput: unwrapInput(effectiveArg0),
              toolOutput: { output: result },
              ...(failed
                ? {
                    toolError: {
                      code: toolExecutionFailureCode(result) ?? undefined,
                      message: String((result as { error?: unknown })?.error ?? 'Tool execution failed'),
                    },
                  }
                : {}),
            },
          );
          return extractHookOutput(after, result);
        } catch (error) {
          if (!errorPhaseEmitted) {
            recordFailure();
            try {
              const afterError = await sink.execute(
                { ...event, phase: options.abortSignal?.aborted ? 'cancel' : 'error', toolStatus: 'error' },
                { toolInput: lifecycleInput, toolError: toToolError(error) },
              );
              if (afterError.toolRecovered && afterError.toolOutput !== undefined) {
                return extractHookOutput(afterError, undefined);
              }
            } catch {
              this.logger.warn('Unable to complete tool failure hook');
            }
          }
          throw error;
        }
      };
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

  private applyProjectOutputFilters(name: string, args: Record<string, unknown>, options?: ToolSetBuildOptions): Record<string, unknown> {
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
