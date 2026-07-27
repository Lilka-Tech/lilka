import { Injectable } from '@nestjs/common';
import { jsonSchema, tool } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { BackgroundProcessRegistry } from '@/server/lilka/tools/domain/services/background-process-registry.service';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/domain/services/workspace-tool-dispatcher.service';
import { DiscoveryToolSetBuilder } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import { ToolRegistryAdapter } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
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
  ) {}

  async buildToolSet(permissions: ToolCallPermissionEntity[], options?: ToolSetBuildOptions): Promise<DomainToolSet> {
    this.logger.info(`input=permissions.length=${permissions.length}`);
    const toolUseMode = options?.toolUseMode ?? AgentCapabilityMode.DIRECT;
    const skillUseMode = options?.skillUseMode ?? AgentCapabilityMode.DIRECT;
    const mcpUseMode = options?.mcpUseMode ?? AgentCapabilityMode.DIRECT;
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
    Object.assign(tools, this.buildDirectTools(directNames, options));
    Object.assign(tools, this.buildDirectTools(this.domainService.subagentOnlyToolNames(options), options));

    if (options?.taskContext?.agencyId) {
      const finalStepId = options.taskContext.finalStepId ?? null;
      tools.send_task = tool({
        description:
          'Continues the current agency task by routing a specific instruction or feedback to another team member inside the same task history. Use this to maintain continuity without creating a separate task. You can target specific members by their stepId from the Team Overview context. To finish the agency run, route to the mandatory Finalizado step with a required label.',
        inputSchema: jsonSchema<{ instruction: string; targetStepId: string; label?: 'cancelado' | 'concluído' | 'falha' | null }>({
          type: 'object',
          properties: {
            instruction: { type: 'string', description: 'The specific task, instruction or feedback to be processed by the recipient.' },
            targetStepId: {
              type: 'string',
              description: 'The stepId of the team member who should receive this task. Required — every agent must explicitly route the task forward.',
            },
            label: {
              type: 'string',
              enum: ['cancelado', 'concluído', 'falha'],
              nullable: true,
              description: `Required when targetStepId is the Finalizado step (${finalStepId ?? 'see Team Overview'}).`,
            },
          },
          required: ['instruction', 'targetStepId'],
        }),
        execute: async ({ instruction, targetStepId, label }) =>
          `Successfully routed this task to member ${targetStepId}${label ? ` with label ${label}` : ''} with instruction: ${instruction.slice(0, 50)}...`,
      }) as unknown as DomainToolSet[string];

      tools.list_executions = tool({
        description:
          'Lists the execution history of the current agency task. Returns a summary of each completed step including step name, agent name, status, and a truncated preview of the output. Use this to understand what previous agents have done before acting.',
        inputSchema: jsonSchema<Record<string, never>>({
          type: 'object',
          properties: {},
        }),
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

      tools.read_execution = tool({
        description:
          'Reads the full input and output of a specific step execution from the current task history. Use the index from list_executions or the stepId to identify which execution to read.',
        inputSchema: jsonSchema<{ stepId?: string; index?: number }>({
          type: 'object',
          properties: {
            stepId: { type: 'string', description: 'The stepId of the execution to read. Takes priority over index.' },
            index: { type: 'number', description: 'The 0-based index of the execution in the list (from list_executions).' },
          },
        }),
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
        tools.complete_subagency = tool({
          description:
            'Completes the current sub-agency scope and returns its result to the parent agency. Optionally select an authorized next step in the parent agency.',
          inputSchema: jsonSchema<{ output: string; targetStepId?: string | null }>({
            type: 'object',
            properties: {
              output: { type: 'string', description: 'The final result or handoff packet for the parent agency.' },
              targetStepId: { type: 'string', nullable: true, description: 'An authorized next step in the parent agency. Omit for its normal next step.' },
            },
            required: ['output'],
          }),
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
        }) as DomainToolSet,
      );
    }

    this.logger.info(`completed tools.length=${Object.keys(tools).length}`);
    return this.injectBackgroundProcessTools(tools, options?.abortSignal);
  }

  private buildDirectTools(names: string[], options?: ToolSetBuildOptions): DomainToolSet {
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
                if (definition.name === 'run_validation' && workspaceCwd && !args.cwd) {
                  args.workspaceCwd = workspaceCwd;
                }
                if (definition.name === 'schedule_sleep') {
                  if (options?.conversationId && !args.conversationId) args.conversationId = options.conversationId;
                  if (options?.agentId && !args.agentId) args.agentId = options.agentId;
                }
                if (definition.name.startsWith('browse_')) {
                  if (options?.projectId && !args.projectId) args.projectId = options.projectId;
                  if (options?.agentId && !args.agentId) args.agentId = options.agentId;
                  if (options?.taskContext?.agencyId && !args.agencyId) args.agencyId = options.taskContext.agencyId;
                }

                return this.workspaceDispatcher.execute(definition.name, args, signal ?? abortSignal);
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
                  if (definition.name === 'run_validation' && workspaceCwd && !args.cwd) {
                    args.workspaceCwd = workspaceCwd;
                  }
                  if (definition.name === 'schedule_sleep') {
                    if (options?.conversationId && !args.conversationId) args.conversationId = options.conversationId;
                    if (options?.agentId && !args.agentId) args.agentId = options.agentId;
                  }
                  if (definition.name.startsWith('browse_')) {
                    if (options?.projectId && !args.projectId) args.projectId = options.projectId;
                    if (options?.agentId && !args.agentId) args.agentId = options.agentId;
                    if (options?.taskContext?.agencyId && !args.agencyId) args.agencyId = options.taskContext.agencyId;
                  }
                  try {
                    return await definition.execute?.(args, signal ?? abortSignal);
                  } catch (error) {
                    return this.toToolFailure(definition.name, error);
                  }
                }
              : undefined;

      const execute = rawExecute ? this.wrapWithBlocking(definition.name, rawExecute, abortSignal) : undefined;

      tools[definition.name] = tool({
        description: definition.description,
        inputSchema: jsonSchema(this.withBlockingParam(definition.parametersSchema) as never),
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
