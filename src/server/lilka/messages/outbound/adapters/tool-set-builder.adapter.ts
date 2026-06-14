import { Injectable } from '@nestjs/common';
import { jsonSchema, tool } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/domain/services/workspace-tool-dispatcher.service';
import { DiscoveryToolSetBuilder } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import { ToolRegistryAdapter } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import type { DomainToolSet, ToolSetBuildOptions } from '@/server/shared/types/message-generation.type';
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

    if (options?.taskContext?.agencyId) {
      tools['send_task'] = tool({
        description:
          'Continues the agency workflow by sending a specific instruction or sub-task to another team member. Use this to maintain proper continuity or distribute work dynamically. You can target specific members by their stepId from the Team Overview context.',
        inputSchema: jsonSchema<{ instruction: string; targetStepId?: string | null }>({
          type: 'object',
          properties: {
            instruction: { type: 'string', description: 'The specific task, instruction or feedback to be processed by the recipient.' },
            targetStepId: {
              type: 'string',
              nullable: true,
              description: 'The stepId of the team member who should receive this task. If omitted, it will follow the default sequence.',
            },
          },
          required: ['instruction'],
        }),
        execute: async ({ instruction, targetStepId }) =>
          `Successfully scheduled task continuity for ${targetStepId ? `member ${targetStepId}` : 'the next member'} with instruction: ${instruction.slice(0, 50)}...`,
      }) as unknown as DomainToolSet[string];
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
    return tools;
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

      const isWorkspaceTool = this.workspaceDispatcher.has(definition.name);
      const execute = isWorkspaceTool
        ? async (input: unknown) => {
            const args = this.toToolInput(input);

            if (this.requiresSkillRef(name) && !this.isSkillRefPermitted(args.ref, skillRefs)) {
              return { error: `Permission denied for skill "${String(args.ref ?? '')}"` };
            }

            return this.workspaceDispatcher.execute(definition.name, args, abortSignal);
          }
        : definition.execute
          ? async (input: unknown) => {
              const args = this.toToolInput(input);

              if (this.requiresSkillRef(name) && !this.isSkillRefPermitted(args.ref, skillRefs)) {
                return { error: `Permission denied for skill "${String(args.ref ?? '')}"` };
              }

              if (definition.name === 'run_shell' && workspaceCwd && !args.cwd) {
                args.cwd = workspaceCwd;
              }
              try {
                return await definition.execute?.(args, abortSignal);
              } catch (error) {
                return this.toToolFailure(definition.name, error);
              }
            }
          : undefined;

      tools[definition.name] = tool({
        description: definition.description,
        inputSchema: jsonSchema(definition.parametersSchema as never),
        ...(execute ? { execute } : {}),
        ...(definition.toModelOutput ? { toModelOutput: definition.toModelOutput } : {}),
      } as never) as unknown as DomainToolSet[string];
    }
    return tools;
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
}
