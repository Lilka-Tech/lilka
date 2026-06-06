import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { MemoryRepository } from '@/server/lilka/memories/domain/repositories/memory.repository';
import { CreateMemoryUseCase } from '@/server/lilka/memories/domain/use-cases/create-memory.use-case';
import { QueryMemoriesUseCase } from '@/server/lilka/memories/domain/use-cases/query-memories.use-case';
import { QueryMemoryProfilesUseCase } from '@/server/lilka/memories/domain/use-cases/query-memory-profiles.use-case';
import { UpdateMemoryUseCase } from '@/server/lilka/memories/domain/use-cases/update-memory.use-case';
import { UpsertMemoryProfileUseCase } from '@/server/lilka/memories/domain/use-cases/upsert-memory-profile.use-case';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';

export const MEMORY_WORKSPACE_TOOL_NAMES = [
  'query_memories',
  'create_memory',
  'update_memory',
  'delete_memory',
  'query_memory_profiles',
  'update_memory_profile',
] as const;

@Injectable()
export class MemoryTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly queryMemoriesUseCase: QueryMemoriesUseCase,
    private readonly createMemoryUseCase: CreateMemoryUseCase,
    private readonly updateMemoryUseCase: UpdateMemoryUseCase,
    private readonly queryMemoryProfilesUseCase: QueryMemoryProfilesUseCase,
    private readonly upsertMemoryProfileUseCase: UpsertMemoryProfileUseCase,
    private readonly memoryRepository: MemoryRepository,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'query_memories',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Query MemPalace memories on demand. Returns granular memory entries. Use this when the injected principal memory is not enough for the current task.',
        parametersSchema: {
          type: 'object',
          properties: {
            scopeType: { type: 'string', enum: Object.values(MemoryScopeType), description: 'Filter by scope type' },
            scopeId: { type: 'string', description: 'Optional scope ID for project, agency, agent, skill, or conversation memories' },
            search: { type: 'string', description: 'Search term to filter memories by title or content' },
            active: { type: 'boolean', description: 'Filter by active status. Defaults to true.' },
          },
        },
        execute: async ({
          scopeType,
          scopeId,
          search,
          active,
        }: {
          scopeType?: MemoryScopeType;
          scopeId?: string | null;
          search?: string;
          active?: boolean;
        }) => {
          const memories = await this.queryMemoriesUseCase.execute({
            scopeType: scopeType ?? MemoryScopeType.USER,
            scopeId: scopeId ?? null,
            search,
            active: active ?? true,
          });
          return WorkspaceToolResultHelper.build('memories', 'listed', { extra: { count: memories.length, memories } });
        },
      },
      {
        name: 'create_memory',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Create a new MemPalace memory entry. Granular memories are not injected automatically; agents query them through memory tools.',
        parametersSchema: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Short title for the memory' },
            content: { type: 'string', description: 'The memory content' },
            scopeType: { type: 'string', enum: Object.values(MemoryScopeType), description: 'Scope type (user, project, agent, skill, conversation, agency)' },
            scopeId: { type: 'string', description: 'Optional scope ID (e.g. agent ID, project ID)' },
            tags: { type: 'array', items: { type: 'string' }, description: 'Optional tags for categorization' },
            source: { type: 'string', description: 'Optional source identifier' },
          },
          required: ['title', 'content', 'scopeType'],
        },
        execute: async (input: { title: string; content: string; scopeType: MemoryScopeType; scopeId?: string; tags?: string[]; source?: string }) => {
          const memory = await this.createMemoryUseCase.execute(input);
          return WorkspaceToolResultHelper.build('memory', 'created', { id: memory.id, name: memory.title });
        },
      },
      {
        name: 'update_memory',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Update an existing memory entry.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'Memory ID to update' },
            title: { type: 'string', description: 'New title' },
            content: { type: 'string', description: 'New content' },
            tags: { type: 'array', items: { type: 'string' }, description: 'New tags' },
            active: { type: 'boolean', description: 'Set active status' },
          },
          required: ['id'],
        },
        execute: async (input: { id: string; title?: string; content?: string; tags?: string[]; active?: boolean }) => {
          const memory = await this.updateMemoryUseCase.execute({ ...input, id: input.id as UUID });
          return WorkspaceToolResultHelper.build('memory', 'updated', { id: memory.id, name: memory.title });
        },
      },
      {
        name: 'delete_memory',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Delete a memory entry by ID.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'Memory ID to delete' },
          },
          required: ['id'],
        },
        execute: async ({ id }: { id: string }) => {
          await this.memoryRepository.deleteMemory(id as UUID);
          return WorkspaceToolResultHelper.build('memory', 'deleted', { id });
        },
      },
      {
        name: 'query_memory_profiles',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Query principal MemPalace memory profiles. These profiles are injected into prompts by user, project, agency, and agent scope.',
        parametersSchema: {
          type: 'object',
          properties: {
            scopeType: { type: 'string', enum: Object.values(MemoryScopeType), description: 'Filter by scope type' },
            scopeId: { type: 'string', description: 'Optional scope ID' },
          },
        },
        execute: async ({ scopeType, scopeId }: { scopeType?: MemoryScopeType; scopeId?: string }) => {
          const profiles = await this.queryMemoryProfilesUseCase.execute({
            ...(scopeType ? { scopeType } : {}),
            ...(scopeId !== undefined ? { scopeId } : {}),
          });
          return WorkspaceToolResultHelper.build('memory_profiles', 'listed', { extra: { count: profiles.length, profiles } });
        },
      },
      {
        name: 'update_memory_profile',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Create or update the principal MemPalace memory profile for a scope. This content is injected into prompts for that scope.',
        parametersSchema: {
          type: 'object',
          properties: {
            scopeType: { type: 'string', enum: [MemoryScopeType.USER, MemoryScopeType.PROJECT, MemoryScopeType.AGENCY, MemoryScopeType.AGENT] },
            scopeId: { type: 'string', description: 'Required for project, agency, and agent. Omit for user/global profile.' },
            content: { type: 'string', description: 'Complete principal memory content for this scope' },
            active: { type: 'boolean', description: 'Whether this profile is injected. Defaults to true.' },
            source: { type: 'string', description: 'Optional source identifier' },
          },
          required: ['scopeType', 'content'],
        },
        execute: async (input: { scopeType: MemoryScopeType; scopeId?: string; content: string; active?: boolean; source?: string }) => {
          const profile = await this.upsertMemoryProfileUseCase.execute({
            ...input,
            scopeId: input.scopeId ?? null,
            updatedBy: 'memory-manager',
          });
          return WorkspaceToolResultHelper.build('memory_profile', 'updated', { id: profile.id, name: profile.scopeType });
        },
      },
    ]);
  }
}
