import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MemoryBackendKind, MemoryStoreScopeType, type MemoryStoreScope } from '@/server/lilka/memories/domain/memory-runtime.types';
import { resolvePrivateMemoryPrincipal } from '@/server/lilka/memories/domain/services/private-memory-principal';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import { MemoryCurationAuditService } from '@/server/lilka/memories/domain/services/memory-curation-audit.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { WORKSPACE_TOOL_GROUP } from '@/server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { registerTools } from '../register-tool';

export const MEMORY_WORKSPACE_TOOL_NAMES = [
  'list_operational_memory_tools', 'read_operational_memory', 'write_operational_memory',
  'list_investigative_memory_tools', 'read_investigative_memory', 'write_investigative_memory', 'read_trigger_source',
] as const;

type MemoryToolInput = { scopeType: MemoryStoreScopeType; operation: string; arguments?: Record<string, unknown>; __activeProjectId?: string | null; __activeTaskId?: string | null };

@Injectable()
export class MemoryTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly gateway: ScopedMemoryMcpGateway,
    private readonly getUserSettings: GetOrCreateDefaultUserSettingsUseCase,
    private readonly audit: MemoryCurationAuditService,
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    @InjectRepository(TaskEntity) private readonly tasks: Repository<TaskEntity>,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      this.listDefinition('list_operational_memory_tools', MemoryBackendKind.OPERATIONAL),
      this.callDefinition('read_operational_memory', MemoryBackendKind.OPERATIONAL, 'read'),
      this.callDefinition('write_operational_memory', MemoryBackendKind.OPERATIONAL, 'write'),
      this.listDefinition('list_investigative_memory_tools', MemoryBackendKind.INVESTIGATIVE),
      this.callDefinition('read_investigative_memory', MemoryBackendKind.INVESTIGATIVE, 'read'),
      this.callDefinition('write_investigative_memory', MemoryBackendKind.INVESTIGATIVE, 'write'),
      {
        name: 'read_trigger_source', group: WORKSPACE_TOOL_GROUP,
        description: 'Read the immutable Lilka trigger provenance attached to the current task. No caller-controlled task or source id is accepted.',
        parametersSchema: { type: 'object', properties: {}, additionalProperties: false },
        execute: async ({ __activeTaskId }: { __activeTaskId?: string | null }) => {
          if (!__activeTaskId) throw new Error('Trigger source is unavailable outside a task execution');
          const task = await this.tasks.findOne({ where: { id: __activeTaskId as never }, select: { id: true, projectId: true, triggerExecution: true } });
          if (!task?.triggerExecution) throw new Error('The current task was not created by a Lilka trigger');
          return { triggerExecution: task.triggerExecution };
        },
      },
    ]);
  }

  private listDefinition(name: string, backend: MemoryBackendKind) {
    return {
      name, group: WORKSPACE_TOOL_GROUP,
      description: `List the permission-classified read and write operations and exact schemas for the ${backend} memory MCP in a server-fixed scope. Listing schemas never grants write access.`,
      parametersSchema: this.scopeSchema,
      execute: async (input: Pick<MemoryToolInput, 'scopeType' | '__activeProjectId'>) => {
        const target = await this.resolveTarget(input.scopeType, input.__activeProjectId);
        return { backend, scopeType: input.scopeType, tools: await this.gateway.listTools({ backend, ...target, access: ['read', 'write'] }) };
      },
    };
  }

  private callDefinition(name: string, backend: MemoryBackendKind, access: 'read' | 'write') {
    return {
      name, group: WORKSPACE_TOOL_GROUP,
      description: `${access === 'read' ? 'Execute a read operation against' : 'Write through'} the official ${backend} memory MCP. Lilka fixes the physical user/project store.`,
      parametersSchema: {
        type: 'object',
        properties: {
          scopeType: this.scopeSchema.properties.scopeType,
          operation: { type: 'string', minLength: 1 },
          arguments: { type: 'object', additionalProperties: true },
        },
        required: ['scopeType', 'operation'], additionalProperties: false,
      },
      execute: async (input: MemoryToolInput, abortSignal?: AbortSignal) => {
        const target = await this.resolveTarget(input.scopeType, input.__activeProjectId);
        const call = () => this.gateway.callTool({ backend, ...target, access: [access], name: input.operation, args: input.arguments, abortSignal });
        if (access === 'read') return call();
        return this.audit.execute({ taskId: input.__activeTaskId, backend, scopeType: input.scopeType, operation: input.operation, args: input.arguments, write: call });
      },
    };
  }

  private readonly scopeSchema = {
    type: 'object',
    properties: { scopeType: { type: 'string', enum: [MemoryStoreScopeType.USER, MemoryStoreScopeType.PROJECT] } },
    required: ['scopeType'], additionalProperties: false,
  } as const;

  private async resolveTarget(scopeType: MemoryStoreScopeType, activeProjectId?: string | null): Promise<{ scope: MemoryStoreScope; project?: ProjectEntity }> {
    if (scopeType === MemoryStoreScopeType.USER) {
      const settings = await this.getUserSettings.execute();
      return { scope: { type: MemoryStoreScopeType.USER, id: resolvePrivateMemoryPrincipal(settings) } };
    }
    if (!activeProjectId) throw new Error('Project memory is unavailable without an active project');
    const project = await this.projects.findOne({ where: { id: activeProjectId as never } });
    if (!project) throw new Error('The active project no longer exists');
    return { scope: { type: MemoryStoreScopeType.PROJECT, id: activeProjectId }, project };
  }
}
