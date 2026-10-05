import { randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { CurationTaskToolPolicyService } from '@/server/lilka/memories/domain/services/curation-task-tool-policy.service';
import { TaskCommentService } from '@/server/lilka/task-comments/domain/services/task-comment.service';
import type { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { BackgroundProcessRegistry } from '@/server/lilka/tools/domain/services/background-process-registry.service';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { DiscoveryToolSetBuilder } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import { ToolRegistryAdapter } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { getAgencyRuntimeCapability, isAgencyRuntimeCapabilityExposed } from '@/server/lilka/tools/outbound/descriptors/runtime-capability.descriptors';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { type AdvisorPolicy, resolveAdvisorPolicy } from '@/server/shared/types/advisor-policy';
import type { AttachedSkillMetadata, DomainToolSet, ToolSetBuildOptions } from '@/server/shared/types/message-generation.type';
import { isStreamInterceptedToolName } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import { validateSendTaskRoute } from '../../domain/services/send-task-route-validation';
import { StreamIdlePauseTracker } from '../../domain/services/stream-idle-pause-tracker.service';
import { ToolSetBuilderService } from '../../domain/services/tool-set-builder.service';
import { validateAgentHarnessCapabilities } from './agent-harness-capabilities';

const CONVERSATION_MEMORY_TOOL_NAMES = [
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
const GUIDE_ACCESS_TOOL_NAMES = ['list_guides', 'search_guides', 'read_guide'] as const;

@Injectable()
export class ToolSetBuilderAdapter implements ToolSetBuilderContract {
  private tool!: typeof import('ai')['tool'];
  private jsonSchema!: typeof import('ai')['jsonSchema'];

  constructor(
    @InjectPinoLogger(ToolSetBuilderAdapter.name)
    private readonly logger: PinoLogger,
    private readonly domainService: ToolSetBuilderService,
    private readonly discoveryBuilder: DiscoveryToolSetBuilder,
    private readonly toolRegistry: ToolRegistryAdapter,
    private readonly workspaceDispatcher: WorkspaceToolDispatcher,
    private readonly discoveryService: ToolDiscoveryService,
    private readonly backgroundProcessRegistry: BackgroundProcessRegistry,
    @Optional() private readonly taskComments?: TaskCommentService,
    @Optional() private readonly customToolRuntime?: CustomToolRuntimeService,
    @Optional() private readonly streamIdlePauseTracker?: StreamIdlePauseTracker,
    @Optional() private readonly curationPolicy?: CurationTaskToolPolicyService,
    @Optional() private readonly hookSink?: ScopedLifecycleSink,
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
    const toolUseMode = options?.toolUseMode ?? AgentCapabilityMode.DIRECT;
    const skillUseMode = options?.skillUseMode ?? AgentCapabilityMode.DIRECT;
    const mcpUseMode = options?.mcpUseMode ?? AgentCapabilityMode.DIRECT;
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
          delivery: toolUseMode === AgentCapabilityMode.DISCOVERY ? 'discovery' : 'direct',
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
    const directSkillNames = skillUseMode === AgentCapabilityMode.DIRECT ? skillNames.filter((name) => name !== 'search_skills') : [];
    // Guide discovery tools are project-scoped, but they are still ordinary tools:
    // only offer them when the agent has actually been granted them AND a project is
    // active. Auto-injecting them for every project (regardless of the agent's
    // permissions) padded the tool catalog with capabilities the agent never received
    // — harmful for System 1 choice models and inconsistent with the permission model.
    const grantedGuideTools =
      options?.projectId && toolUseMode === AgentCapabilityMode.DIRECT ? GUIDE_ACCESS_TOOL_NAMES.filter((name) => permittedNames.includes(name)) : [];
    const directNames = [...(toolUseMode === AgentCapabilityMode.DIRECT ? permittedNames : []), ...directSkillNames, ...grantedGuideTools];
    const progressiveNames = [
      ...(toolUseMode === AgentCapabilityMode.DISCOVERY ? permittedNames : []),
      ...(skillUseMode === AgentCapabilityMode.DISCOVERY ? skillNames : []),
    ];

    const tools: DomainToolSet = {};
    Object.assign(tools, await this.buildDirectTools(directNames, permissions, options, toolExecutionMode, customDefinitions));

    // Synthetic per-advisor tools (`ask_advisor_<slug>`) are declaration-only and intercepted in
    // the generation stream. Expose them only in DIRECT tool mode (parity with subagent tools).
    if (toolUseMode === AgentCapabilityMode.DIRECT && options?.advisorBindings) {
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
                message: 'No step executions recorded yet.',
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
            if (!executions.length) return { error: 'No step executions recorded.' };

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

    if (mcpUseMode === AgentCapabilityMode.DIRECT && permittedMcpNames.length > 0) {
      Object.assign(tools, await this.buildDirectMcpTools(permittedMcpNames, options?.abortSignal));
    }

    const includeDiscoveryMcp = mcpUseMode === AgentCapabilityMode.DISCOVERY && permittedMcpNames.length > 0;
    if (progressiveNames.length > 0 || includeDiscoveryMcp) {
      const customTools = new Map([...customDefinitions.values()].map((definition) => [definition.name, definition]));
      Object.assign(
        tools,
        (await this.discoveryBuilder.build(progressiveNames, includeDiscoveryMcp ? permittedMcpNames : [], {
          executionScope: {
            projectId: options?.projectId,
            agentId: options?.agentId,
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
      for (const name of Object.keys(tools))
        if (!curationAllowed.has(name) && !(toolUseMode === AgentCapabilityMode.DISCOVERY && ['search_tools', 'execute_tool'].includes(name)))
          delete tools[name];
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
    return toolExecutionMode === ToolExecutionMode.ASYNC ? this.injectBackgroundProcessTools(tools, options?.abortSignal) : tools;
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

  private async buildDirectTools(
    names: string[],
    permissions: ToolCallPermissionEntity[],
    options?: ToolSetBuildOptions,
    toolExecutionMode: ToolExecutionMode = ToolExecutionMode.SYNC,
    customDefinitions: Map<string, ToolDefinition> = new Map(),
  ): Promise<DomainToolSet> {
    const tools: DomainToolSet = {};
    const abortSignal = options?.abortSignal;
    const workspaceCwd = options?.workspaceCwd;
    const skillRefs = options?.skillRefs ?? [];
    const permittedNames = Array.from(new Set(names));
    for (const name of permittedNames) {
      const customEntity = permissions.find((permission) => permission.tool?.name === name && permission.tool.kind === 'custom')?.tool ?? null;
      const definition = customEntity
        ? (customDefinitions.get(customEntity.id) ?? null)
        : (this.workspaceDispatcher.getSchema(name) ?? this.toolRegistry.get(name));
      if (!definition) continue;
      const isSubagentTool = isStreamInterceptedToolName(definition.name);
      const isWorkspaceTool = this.workspaceDispatcher.has(definition.name);
      const definitionExecute = definition.execute;
      const rawExecute: ((input: unknown, signal?: AbortSignal) => Promise<unknown>) | undefined = isSubagentTool
        ? undefined // Subagent tools are intercepted in processStream for streaming events
        : definition.name === 'list_skills' && Array.isArray(options?.attachedSkills)
          ? async () => this.formatAttachedSkills(options.attachedSkills ?? [])
          : isWorkspaceTool
            ? async (input: unknown, signal?: AbortSignal) => {
                const args = this.toToolInput(input);
                if (this.requiresSkillRef(name) && !this.isSkillRefPermitted(args.ref, skillRefs)) {
                  return {
                    error: `Permission denied for skill "${String(args.ref ?? '')}"`,
                  };
                }

                if ((definition.name === 'run_shell' || definition.name.startsWith('git_')) && workspaceCwd && !args.cwd) {
                  args.cwd = workspaceCwd;
                }
                this.applyProjectOutputFilters(definition.name, args, options);
                if (definition.name === 'run_validation' && workspaceCwd && !args.cwd) {
                  args.workspaceCwd = workspaceCwd;
                }
                if (definition.name === 'schedule_sleep') {
                  if (options?.conversationId && !args.conversationId) args.conversationId = options.conversationId;
                  if (options?.agentId && !args.agentId) args.agentId = options.agentId;
                }
                if ((definition.name.includes('trigger') || definition.name.includes('sleep')) && options?.projectId && !args.projectId)
                  args.projectId = options.projectId;
                if (definition.name === 'create_task' && options?.taskContext?.taskId && !args.spawnedByTaskId) {
                  args.spawnedByTaskId = options.taskContext.taskId;
                }
                if (definition.name === 'create_task' && options?.projectId && !args.projectId) {
                  args.projectId = options.projectId;
                }
                if (definition.name === 'create_task' && options?.conversationId && !args.conversationId) {
                  args.conversationId = options.conversationId;
                }

                return this.executeTool(definition.name, args, options, signal ?? abortSignal, (patchedArgs) =>
                  this.workspaceDispatcher.execute(definition.name, patchedArgs, signal ?? abortSignal, {
                    projectId: options?.projectId,
                    agentId: options?.agentId,
                  }),
                );
              }
            : definitionExecute
              ? async (input: unknown, signal?: AbortSignal) => {
                  const args = this.toToolInput(input);
                  if ((GUIDE_ACCESS_TOOL_NAMES as readonly string[]).includes(definition.name)) {
                    args.__activeProjectId = options?.projectId;
                    args.__activeAgentId = options?.agentId;
                    args.__generationRunId = options?.generationRunId;
                  }
                  if (this.requiresSkillRef(name) && !this.isSkillRefPermitted(args.ref, skillRefs)) {
                    return {
                      error: `Permission denied for skill "${String(args.ref ?? '')}"`,
                    };
                  }

                  if ((definition.name === 'run_shell' || definition.name.startsWith('git_')) && workspaceCwd && !args.cwd) {
                    args.cwd = workspaceCwd;
                  }
                  this.applyProjectOutputFilters(definition.name, args, options);
                  if (definition.name === 'run_validation' && workspaceCwd && !args.cwd) {
                    args.workspaceCwd = workspaceCwd;
                  }
                  if (definition.name === 'schedule_sleep') {
                    if (options?.conversationId && !args.conversationId) args.conversationId = options.conversationId;
                    if (options?.agentId && !args.agentId) args.agentId = options.agentId;
                  }
                  if ((definition.name.includes('trigger') || definition.name.includes('sleep')) && options?.projectId && !args.projectId)
                    args.projectId = options.projectId;
                  if (definition.name === 'create_task' && options?.taskContext?.taskId && !args.spawnedByTaskId) {
                    args.spawnedByTaskId = options.taskContext.taskId;
                  }
                  if (definition.name === 'create_task' && options?.projectId && !args.projectId) {
                    args.projectId = options.projectId;
                  }
                  if (definition.name === 'create_task' && options?.conversationId && !args.conversationId) {
                    args.conversationId = options.conversationId;
                  }
                  try {
                    return await this.executeTool(definition.name, args, options, signal ?? abortSignal, (patchedArgs) =>
                      definitionExecute(patchedArgs, signal ?? abortSignal),
                    );
                  } catch (error) {
                    return this.toToolFailure(definition.name, error);
                  }
                }
              : undefined;

      const execute = rawExecute
        ? toolExecutionMode === ToolExecutionMode.ASYNC
          ? this.wrapWithBlocking(definition.name, rawExecute, abortSignal)
          : async (input: unknown) => {
              const args = this.toToolInput(input);
              delete args.blocking;
              return rawExecute(args, abortSignal);
            }
        : undefined;

      const inputSchema =
        toolExecutionMode === ToolExecutionMode.ASYNC
          ? this.jsonSchema(this.withBlockingParam(definition.parametersSchema) as never)
          : this.jsonSchema(definition.parametersSchema as never);

      tools[definition.name] = this.tool({
        description: definition.description,
        inputSchema,
        ...(execute ? { execute } : {}),
        ...(definition.toModelOutput ? { toModelOutput: definition.toModelOutput } : {}),
      } as never) as unknown as DomainToolSet[string];
    }
    return tools;
  }

  private formatAttachedSkills(skills: AttachedSkillMetadata[]): Array<Record<string, unknown>> {
    return skills.map((skill) => ({
      id: skill.id,
      name: skill.name,
      description: skill.description,
      groupId: null,
      groupName: null,
    }));
  }

  private async executeTool<T>(
    name: string,
    args: Record<string, unknown>,
    options: ToolSetBuildOptions | undefined,
    signal: AbortSignal | undefined,
    execute: (args: Record<string, unknown>) => Promise<T>,
  ): Promise<T> {
    const operationId = randomUUID();
    const runId = options?.generationRunId ?? operationId;
    const event = {
      boundary: 'tool' as const,
      operationId,
      runId,
      planRevision: 0,
      projectId: options?.projectId,
      agentId: options?.agentId,
      toolName: name,
      signal,
    };
    const before = await this.hookSink?.execute({ ...event, phase: 'before' }, { toolInput: args });
    const patchedArgs = (before?.toolInput ?? args) as Record<string, unknown>;
    const perform = () => execute(patchedArgs);
    try {
      const result = await this.performToolExecution(options?.generationRunId, perform);
      return await this.applyToolOutput(event, result);
    } catch (error) {
      const recovered = await this.recoverToolError(event, signal, error);
      if (recovered.recovered) return recovered.value as T;
      throw error;
    }
  }

  private performToolExecution<T>(runId: string | undefined, perform: () => Promise<T>): Promise<T> {
    return runId && this.streamIdlePauseTracker ? this.streamIdlePauseTracker.runPaused(runId as UUID, 'tool-execute', perform) : perform();
  }

  private async applyToolOutput<T>(
    event: {
      boundary: 'tool';
      operationId: string;
      runId: string;
      planRevision: number;
      projectId?: string;
      agentId?: string;
      toolName: string;
      signal?: AbortSignal;
    },
    result: T,
  ): Promise<T> {
    const structuredOutput = result !== null && typeof result === 'object' && !Array.isArray(result);
    const output = structuredOutput ? (result as Record<string, unknown>) : { value: result };
    const after = await this.hookSink?.execute({ ...event, phase: 'after' }, { toolOutput: output });
    const patchedOutput = (after?.toolOutput ?? output) as Record<string, unknown>;
    return (structuredOutput ? patchedOutput : patchedOutput.value) as T;
  }

  private async recoverToolError(
    event: {
      boundary: 'tool';
      operationId: string;
      runId: string;
      planRevision: number;
      projectId?: string;
      agentId?: string;
      toolName: string;
      signal?: AbortSignal;
    },
    signal: AbortSignal | undefined,
    error: unknown,
  ): Promise<{ recovered: boolean; value?: unknown }> {
    // Cancellations always propagate; only genuine failures are eligible for recovery.
    const cancelled = signal?.aborted === true;
    const message = error instanceof Error ? error.message : String(error);
    // Seed both `error` and a null `output` so a recovery patch (replace /output) applies cleanly.
    const initialOutput: Record<string, unknown> = { error: message, output: null };
    const result = await this.hookSink?.execute({ ...event, phase: cancelled ? 'cancel' : 'error' }, { toolError: message, toolOutput: initialOutput });
    if (cancelled || !result) return { recovered: false };
    const patched = result.toolOutput as Record<string, unknown> | undefined;
    // Recover only when the Hook produced a non-null substitute output.
    if (patched && patched.output !== null && patched.output !== undefined) {
      return { recovered: true, value: patched.output };
    }
    return { recovered: false };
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
    if (name === 'rename_current_conversation') args.__activeConversationId = options?.conversationId ?? null;
    return args;
  }

  private requiresSkillRef(name: string): boolean {
    return name === 'read_skill' || name === 'execute_skill_script';
  }

  private isSkillRefPermitted(ref: unknown, permittedSkillRefs: string[]): boolean {
    if (typeof ref !== 'string') return false;
    const normalizedRef = ref.trim().toLowerCase();
    return permittedSkillRefs.some((item) => {
      const normalizedItem = item.trim().toLowerCase();
      return normalizedRef === normalizedItem || normalizedRef.endsWith(`:${normalizedItem}`);
    });
  }

  private async buildDirectMcpTools(permittedMcpNames: string[], abortSignal?: AbortSignal): Promise<DomainToolSet> {
    const tools: DomainToolSet = {};
    const mcpTools = await this.discoveryService.findMcp('', true, permittedMcpNames);
    for (const mcpTool of mcpTools) {
      // MCP permits an object schema without properties. OpenAI-compatible
      // providers may require the explicit empty map even for no-argument tools.
      const parameters = mcpTool.parameters ?? { type: 'object' };
      const inputSchema = parameters.properties === undefined ? { ...parameters, properties: {} } : parameters;
      tools[mcpTool.name] = this.tool({
        description: mcpTool.description,
        inputSchema: this.jsonSchema(inputSchema as never),
        execute: async (input: unknown) => this.discoveryService.executeMcp(mcpTool.name, this.toToolInput(input), permittedMcpNames, abortSignal),
      } as never) as unknown as DomainToolSet[string];
      tools[mcpTool.name].actionProviderId = 'mcp';
    }
    return tools;
  }

  private toToolInput(input: unknown): Record<string, unknown> {
    return input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  }

  private toToolFailure(name: string, error: unknown): Record<string, unknown> {
    const message = error instanceof Error && error.message.trim() ? error.message : String(error);
    const normalized = message.toLowerCase();
    const code =
      normalized.includes('permission') || normalized.includes('denied')
        ? 'TOOL_PERMISSION_DENIED'
        : normalized.includes('not found')
          ? 'TOOL_NOT_FOUND'
          : 'TOOL_EXECUTION_ERROR';
    const cause =
      code === 'TOOL_PERMISSION_DENIED'
        ? 'The agent does not have permission or configuration required for this tool action.'
        : code === 'TOOL_NOT_FOUND'
          ? 'The tool input references a resource that is not present in the current workspace or runtime.'
          : 'The tool failed while processing the request.';
    return {
      success: false,
      error: message,
      code,
      cause,
      nextStep: `Review the input and configuration for ${name}, then retry with corrected arguments.`,
      details: { tool: name },
    };
  }

  private wrapWithBlocking(
    toolName: string,
    executeFn: (input: unknown, abortSignal?: AbortSignal) => Promise<unknown>,
    parentAbortSignal?: AbortSignal,
  ): (input: unknown) => Promise<unknown> {
    return async (input: unknown) => {
      const args = this.toToolInput(input);
      const explicitBlocking = args.blocking;
      delete args.blocking;

      const shouldBlock = explicitBlocking !== undefined ? explicitBlocking === true : true;

      if (shouldBlock) {
        return executeFn(args, parentAbortSignal);
      }

      const { processId } = this.backgroundProcessRegistry.register(toolName, (childAbortSignal) => {
        return executeFn(args, childAbortSignal);
      });

      return { processId, status: 'running', tool: toolName };
    };
  }

  private withBlockingParam(schema: Record<string, unknown>): Record<string, unknown> {
    const properties = (schema.properties ?? {}) as Record<string, unknown>;
    return {
      ...schema,
      properties: {
        ...properties,
        blocking: {
          type: 'boolean',
          description: 'If false, run in background and return a processId. Default: true (wait for result).',
        },
      },
    };
  }

  private injectBackgroundProcessTools(tools: DomainToolSet, abortSignal?: AbortSignal): DomainToolSet {
    tools.check_process = this.tool({
      description: 'Check the status of a background process. Returns status and result if completed.',
      inputSchema: this.jsonSchema<{ processId: string }>({
        type: 'object',
        properties: {
          processId: {
            type: 'string',
            description: 'The process ID to check.',
          },
        },
        required: ['processId'],
      }),
      execute: async ({ processId }) => {
        const status = this.backgroundProcessRegistry.getStatus(processId);
        return (
          status ?? {
            processId,
            status: 'not_found',
            error: `Process "${processId}" not found`,
          }
        );
      },
    }) as unknown as DomainToolSet[string];

    tools.await_process = this.tool({
      description: 'Wait for a background process to complete. Blocks until the process finishes and returns the result.',
      inputSchema: this.jsonSchema<{ processId: string }>({
        type: 'object',
        properties: {
          processId: {
            type: 'string',
            description: 'The process ID to wait for.',
          },
        },
        required: ['processId'],
      }),
      execute: async ({ processId }) => {
        return this.backgroundProcessRegistry.waitForCompletion(processId, abortSignal);
      },
    }) as unknown as DomainToolSet[string];

    return tools;
  }
}
