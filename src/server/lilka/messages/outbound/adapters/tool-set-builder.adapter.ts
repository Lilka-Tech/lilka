import { Injectable, Optional } from '@nestjs/common';
import { jsonSchema, tool } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TaskCommentService } from '@/server/lilka/task-comments/domain/services/task-comment.service';
import { GitMutationGrantService } from '@/server/lilka/tig/domain/services/git-mutation-grant.service';
import { TigGitGatewayService } from '@/server/lilka/tig/domain/services/tig-git-gateway.service';
import { TigGitOperationCatalogService } from '@/server/lilka/tig/domain/services/tig-git-operation-catalog.service';
import type { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { BackgroundProcessRegistry } from '@/server/lilka/tools/domain/services/background-process-registry.service';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/domain/services/workspace-tool-dispatcher.service';
import { DiscoveryToolSetBuilder } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import { ToolRegistryAdapter } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { getAgencyRuntimeCapability } from '@/server/lilka/tools/outbound/descriptors/runtime-capability.descriptors';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import type { AttachedSkillMetadata, DomainToolSet, ToolSetBuildOptions } from '@/server/shared/types/message-generation.type';
import { SUBAGENT_TOOL_NAMES } from '@/server/shared/types/message-generation.type';
import { ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import { ToolSetBuilderService } from '../../domain/services/tool-set-builder.service';

@Injectable()
export class ToolSetBuilderAdapter implements ToolSetBuilderContract {
  constructor(
    @InjectPinoLogger(ToolSetBuilderAdapter.name)
    private readonly logger: PinoLogger,
    private readonly domainService: ToolSetBuilderService,
    private readonly discoveryBuilder: DiscoveryToolSetBuilder,
    private readonly toolRegistry: ToolRegistryAdapter,
    private readonly workspaceDispatcher: WorkspaceToolDispatcher,
    private readonly discoveryService: ToolDiscoveryService,
    private readonly backgroundProcessRegistry: BackgroundProcessRegistry,
    private readonly gitGrants: GitMutationGrantService,
    private readonly tigGitGateway: TigGitGatewayService,
    private readonly tigGitCatalog: TigGitOperationCatalogService,
    @Optional() private readonly taskComments?: TaskCommentService,
  ) {}

  async buildToolSet(permissions: ToolCallPermissionEntity[], options?: ToolSetBuildOptions): Promise<DomainToolSet> {
    this.logger.debug(`input=permissions.length=${permissions.length}`);
    const toolUseMode = options?.toolUseMode ?? AgentCapabilityMode.DIRECT;
    const skillUseMode = options?.skillUseMode ?? AgentCapabilityMode.DIRECT;
    const mcpUseMode = options?.mcpUseMode ?? AgentCapabilityMode.DIRECT;
    const toolExecutionMode = options?.toolExecutionMode ?? ToolExecutionMode.SYNC;
    const permittedNames = this.domainService.extractPermittedNames(permissions, options);
    const permittedMcpNames = this.domainService.extractPermittedMcpNames(permissions);
    const skillNames = this.domainService.extractSkillAccessNames(options);
    const directSkillNames = skillUseMode === AgentCapabilityMode.DIRECT ? skillNames.filter((name) => name !== 'search_skills') : [];
    const directNames = [...(toolUseMode === AgentCapabilityMode.DIRECT ? permittedNames : []), ...directSkillNames];
    const progressiveNames = [
      ...(toolUseMode === AgentCapabilityMode.DISCOVERY ? permittedNames : []),
      ...(skillUseMode === AgentCapabilityMode.DISCOVERY ? skillNames : []),
    ];

    const tools: DomainToolSet = {};
    Object.assign(tools, this.buildDirectTools(directNames, options, toolExecutionMode));

    if (options?.taskContext?.agencyId) {
      const finalStepId = options.taskContext.finalStepId ?? null;
      const failStepId = options.taskContext.failStepId ?? null;
      const sendTaskDefinition = getAgencyRuntimeCapability('send_task');
      tools.send_task = tool({
        description: sendTaskDefinition.description,
        inputSchema: jsonSchema<{ instruction: string; targetStepId: string }>(sendTaskDefinition.parametersSchema),
        execute: async ({ instruction, targetStepId }) => {
          if ((finalStepId && targetStepId === finalStepId) || (failStepId && targetStepId === failStepId)) {
            return {
              success: false,
              code: 'SEND_TASK_TERMINAL_TARGET',
              error: 'send_task accepts only nonterminal destinations; final and fail steps are server-owned.',
              nextStep: 'Call finish_task_with_status instead.',
            };
          }
          return { success: true, targetStepId, instructionPreview: instruction.slice(0, 120) };
        },
      }) as unknown as DomainToolSet[string];

      const postTaskCommentDefinition = getAgencyRuntimeCapability('post_task_comment');
      tools.post_task_comment = tool({
        description: postTaskCommentDefinition.description,
        inputSchema: jsonSchema<{
          type: 'handoff' | 'finding' | 'decision' | 'risk' | 'question' | 'validation' | 'summary';
          body: string;
          evidence?: Array<{ kind: 'message' | 'trace_event' | 'tool_event' | 'file' | 'revision' | 'comment'; ref: string; label?: string }>;
        }>(postTaskCommentDefinition.parametersSchema),
        execute: async ({ type, body, evidence }) => {
          if (!this.taskComments) return { success: false, code: 'TASK_COMMENTS_UNAVAILABLE', error: 'Task comments are unavailable.' };
          const comment = await this.taskComments.append({
            taskId: options.taskContext?.taskId ?? '',
            tigRootId: options.taskContext?.tigRootId ?? null,
            stepId: options.taskContext?.stepId ?? null,
            type,
            body,
            evidence: evidence ?? null,
            authorType: 'agent',
            authorId: options.agentId ?? null,
          });
          return { success: true, commentId: comment.id, createdAt: comment.createdAt.toISOString() };
        },
      }) as unknown as DomainToolSet[string];

      const listTaskCommentsDefinition = getAgencyRuntimeCapability('list_task_comments');
      tools.list_task_comments = tool({
        description: listTaskCommentsDefinition.description,
        inputSchema: jsonSchema<{
          types?: Array<'handoff' | 'finding' | 'decision' | 'risk' | 'question' | 'validation' | 'summary'>;
          stepId?: string;
          attempt?: number;
          cursor?: string;
          limit?: number;
        }>(listTaskCommentsDefinition.parametersSchema),
        execute: async ({ types, stepId, attempt, cursor, limit }) => {
          if (!this.taskComments) return { comments: [], nextCursor: null, error: 'Task comments are unavailable.' };
          const page = await this.taskComments.list({
            taskId: options.taskContext?.taskId,
            tigRootId: options.taskContext?.tigRootId ?? undefined,
            types,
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
              type: comment.type,
              authorType: comment.authorType,
              authorName: comment.authorName ?? null,
              body: comment.body,
              evidence: comment.evidence ?? [],
              createdAt: comment.createdAt.toISOString(),
            })),
            nextCursor: page.nextCursor,
          };
        },
      }) as unknown as DomainToolSet[string];

      const finishTaskDefinition = getAgencyRuntimeCapability('finish_task_with_status');
      tools.finish_task_with_status = tool({
        description: options.taskContext.terminalStep
          ? 'Finishes the current task. Use exactly once after the terminal work is complete.'
          : 'Terminal completion tool. This step is nonterminal, so calling it returns a typed error; use send_task.',
        inputSchema: jsonSchema<{
          status: 'completed' | 'failed' | 'cancelled';
          summary: string;
          validation?: string;
          revisionId?: string;
          failureCode?: string;
          failureMessage?: string;
          evidence?: Array<{ kind: 'message' | 'trace_event' | 'tool_event' | 'file' | 'revision' | 'comment'; ref: string; label?: string }>;
        }>(finishTaskDefinition.parametersSchema),
        execute: async ({ status, summary, validation, revisionId, failureCode, failureMessage, evidence }) =>
          options.taskContext?.terminalStep
            ? options.taskContext.commitTerminalOutcome
              ? {
                  success: true,
                  ...(await options.taskContext.commitTerminalOutcome({
                    status,
                    summary,
                    validation: validation ?? null,
                    revisionId: revisionId ?? null,
                    failureCode: failureCode ?? null,
                    failureMessage: failureMessage ?? null,
                    evidence: evidence ?? [],
                  })),
                }
              : {
                  success: false,
                  code: 'TASK_TERMINAL_COMMIT_UNAVAILABLE',
                  error: 'The task outcome could not be committed by this transport.',
                }
            : {
                success: false,
                code: 'TASK_STEP_NOT_TERMINAL',
                error: 'This step cannot finish the task.',
                nextStep: 'Call send_task with an allowed nonterminal destination.',
              },
      }) as unknown as DomainToolSet[string];

      const listExecutionsDefinition = getAgencyRuntimeCapability('list_executions');
      tools.list_executions = tool({
        description: listExecutionsDefinition.description,
        inputSchema: jsonSchema<Record<string, never>>(listExecutionsDefinition.parametersSchema),
        execute: async () => {
          const resolveExecutions = options.taskContext?.resolveStepExecutions;
          if (!resolveExecutions) return { executions: [], message: 'No execution history available.' };
          const executions = await resolveExecutions();
          if (!executions.length) return { executions: [], message: 'No step executions recorded yet.' };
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

      const readExecutionDefinition = getAgencyRuntimeCapability('read_execution');
      tools.read_execution = tool({
        description: readExecutionDefinition.description,
        inputSchema: jsonSchema<{ stepId?: string; index?: number }>(readExecutionDefinition.parametersSchema),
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

          if (!execution) return { error: `Execution not found for ${stepId ? `stepId=${stepId}` : `index=${index}`}` };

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

      if (options.taskContext.canExitSubagency) {
        const completeSubagencyDefinition = getAgencyRuntimeCapability('complete_subagency');
        tools.complete_subagency = tool({
          description: completeSubagencyDefinition.description,
          inputSchema: jsonSchema<{ output: string; targetStepId?: string | null }>(completeSubagencyDefinition.parametersSchema),
          execute: async ({ output, targetStepId }) => `Sub-agency completed${targetStepId ? `; returning to ${targetStepId}` : ''}: ${output.slice(0, 50)}...`,
        }) as unknown as DomainToolSet[string];
      }
    }

    if (mcpUseMode === AgentCapabilityMode.DIRECT && permittedMcpNames.length > 0) {
      Object.assign(tools, await this.buildDirectMcpTools(permittedMcpNames, options?.abortSignal));
    }

    const includeDiscoveryMcp = mcpUseMode === AgentCapabilityMode.DISCOVERY && permittedMcpNames.length > 0;
    if (progressiveNames.length > 0 || includeDiscoveryMcp) {
      Object.assign(
        tools,
        this.discoveryBuilder.build(progressiveNames, includeDiscoveryMcp ? permittedMcpNames : [], {
          abortSignal: options?.abortSignal,
          permittedSkillRefs: options?.skillRefs ?? [],
          attachedSkills: options?.attachedSkills,
          subagentDiscovery: options?.subagentDiscovery,
          toolExecutionMode,
          transformToolArgs: (name, args) => this.applyProjectOutputFilters(name, args, options),
        }) as DomainToolSet,
      );
    }

    this.logger.debug(`completed tools.length=${Object.keys(tools).length}`);
    return toolExecutionMode === ToolExecutionMode.ASYNC ? this.injectBackgroundProcessTools(tools, options?.abortSignal) : tools;
  }

  private buildDirectTools(names: string[], options?: ToolSetBuildOptions, toolExecutionMode: ToolExecutionMode = ToolExecutionMode.SYNC): DomainToolSet {
    const tools: DomainToolSet = {};
    const abortSignal = options?.abortSignal;
    const workspaceCwd = options?.workspaceCwd;
    const skillRefs = options?.skillRefs ?? [];
    const permittedNames = Array.from(new Set(names));
    for (const name of permittedNames) {
      const definition = this.workspaceDispatcher.getSchema(name) ?? this.toolRegistry.get(name);
      if (!definition) continue;

      const isSubagentTool = (SUBAGENT_TOOL_NAMES as readonly string[]).includes(definition.name);
      const isWorkspaceTool = this.workspaceDispatcher.has(definition.name);
      const rawExecute: ((input: unknown, signal?: AbortSignal) => Promise<unknown>) | undefined = isSubagentTool
        ? undefined // Subagent tools are intercepted in processStream for streaming events
        : definition.name === 'list_skills' && Array.isArray(options?.attachedSkills)
          ? async () => this.formatAttachedSkills(options.attachedSkills ?? [])
          : isWorkspaceTool
            ? async (input: unknown, signal?: AbortSignal) => {
                const args = this.toToolInput(input);
                if (this.requiresSkillRef(name) && !this.isSkillRefPermitted(args.ref, skillRefs)) {
                  return { error: `Permission denied for skill "${String(args.ref ?? '')}"` };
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
                if (definition.name.startsWith('browse_')) {
                  if (options?.projectId && !args.projectId) args.projectId = options.projectId;
                  if (options?.agentId && !args.agentId) args.agentId = options.agentId;
                  if (options?.taskContext?.agencyId && !args.agencyId) args.agencyId = options.taskContext.agencyId;
                }
                if (definition.name === 'create_task' && options?.taskContext?.taskId && !args.spawnedByTaskId) {
                  args.spawnedByTaskId = options.taskContext.taskId;
                }
                if (definition.name === 'create_task' && options?.projectId && !args.projectId) {
                  args.projectId = options.projectId;
                }
                if (definition.name === 'create_task' && options?.conversationId && !args.conversationId) {
                  args.conversationId = options.conversationId;
                }

                return this.executeWithTigGit(definition.name, args, options, () =>
                  this.workspaceDispatcher.execute(definition.name, args, signal ?? abortSignal),
                );
              }
            : definition.execute
              ? async (input: unknown, signal?: AbortSignal) => {
                  const args = this.toToolInput(input);
                  if (this.requiresSkillRef(name) && !this.isSkillRefPermitted(args.ref, skillRefs)) {
                    return { error: `Permission denied for skill "${String(args.ref ?? '')}"` };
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
                  if (definition.name.startsWith('browse_')) {
                    if (options?.projectId && !args.projectId) args.projectId = options.projectId;
                    if (options?.agentId && !args.agentId) args.agentId = options.agentId;
                    if (options?.taskContext?.agencyId && !args.agencyId) args.agencyId = options.taskContext.agencyId;
                  }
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
                    return await this.executeWithTigGit(definition.name, args, options, () => definition.execute!(args, signal ?? abortSignal));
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
          ? jsonSchema(this.withBlockingParam(definition.parametersSchema) as never)
          : jsonSchema(definition.parametersSchema as never);

      tools[definition.name] = tool({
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

  private async executeWithTigGit<T>(
    name: string,
    args: Record<string, unknown>,
    options: ToolSetBuildOptions | undefined,
    execute: () => Promise<T>,
  ): Promise<T> {
    const mapped = this.tigGitCatalog.resolve(name, args);
    if (!mapped) return execute();
    const context = options?.tigGitContext;
    if (!context) throw new Error(`A operação Git ${name} requer autorização TIG vinculada ao turno e ao scope.`);
    const cwd = typeof args.cwd === 'string' ? args.cwd : options?.workspaceCwd;
    if (!cwd) throw new Error('A operação Git requer a sessão TIG como cwd.');
    const grants = (mapped.operations ?? [mapped]).map((operation) =>
      this.gitGrants.require(context.turnId, context.scopeId, operation.operation, operation.argv),
    );
    const grant = grants[0];
    return this.tigGitGateway.execute({
      grant,
      operation: mapped.operation,
      args: mapped.argv,
      cwd,
      repositoryId: context.repositoryId,
      shellCommand: mapped.shellCommand,
      execute,
    });
  }

  private applyProjectOutputFilters(name: string, args: Record<string, unknown>, options?: ToolSetBuildOptions): Record<string, unknown> {
    if (name === 'run_shell' && options?.useRtk) args.useRtk = true;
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
      tools[mcpTool.name] = tool({
        description: mcpTool.description,
        inputSchema: jsonSchema((mcpTool.parameters ?? {}) as never),
        execute: async (input: unknown) => this.discoveryService.executeMcp(mcpTool.name, this.toToolInput(input), permittedMcpNames, abortSignal),
      } as never) as unknown as DomainToolSet[string];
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
    tools.check_process = tool({
      description: 'Check the status of a background process. Returns status and result if completed.',
      inputSchema: jsonSchema<{ processId: string }>({
        type: 'object',
        properties: { processId: { type: 'string', description: 'The process ID to check.' } },
        required: ['processId'],
      }),
      execute: async ({ processId }) => {
        const status = this.backgroundProcessRegistry.getStatus(processId);
        return status ?? { processId, status: 'not_found', error: `Process "${processId}" not found` };
      },
    }) as unknown as DomainToolSet[string];

    tools.await_process = tool({
      description: 'Wait for a background process to complete. Blocks until the process finishes and returns the result.',
      inputSchema: jsonSchema<{ processId: string }>({
        type: 'object',
        properties: { processId: { type: 'string', description: 'The process ID to wait for.' } },
        required: ['processId'],
      }),
      execute: async ({ processId }) => {
        return this.backgroundProcessRegistry.waitForCompletion(processId, abortSignal);
      },
    }) as unknown as DomainToolSet[string];

    return tools;
  }
}
