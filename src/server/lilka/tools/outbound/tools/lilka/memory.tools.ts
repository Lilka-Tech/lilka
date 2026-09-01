import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { MemoryRepository } from '@/server/lilka/memories/domain/repositories/memory.repository';
import { resolvePrivateMemoryPrincipal } from '@/server/lilka/memories/domain/services/private-memory-principal';
import { CreateMemoryUseCase } from '@/server/lilka/memories/domain/use-cases/create-memory.use-case';
import { QueryMemoriesUseCase } from '@/server/lilka/memories/domain/use-cases/query-memories.use-case';
import { QueryMemoryProfilesUseCase } from '@/server/lilka/memories/domain/use-cases/query-memory-profiles.use-case';
import { UpdateMemoryUseCase } from '@/server/lilka/memories/domain/use-cases/update-memory.use-case';
import { UpsertMemoryProfileUseCase } from '@/server/lilka/memories/domain/use-cases/upsert-memory-profile.use-case';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';

export const MEMORY_WORKSPACE_TOOL_NAMES = [
  'query_memories',
  'search_memories',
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
    private readonly getUserSettings: GetOrCreateDefaultUserSettingsUseCase,
  ) {}

  private async authoritativeScope(
    scopeType: MemoryScopeType,
    _scopeId?: string | null,
    activeProjectId?: string | null,
  ): Promise<{ scopeType: MemoryScopeType; scopeId: string }> {
    if (scopeType === MemoryScopeType.USER) {
      const settings = await this.getUserSettings.execute();
      return { scopeType, scopeId: resolvePrivateMemoryPrincipal(settings) };
    }
    if (!activeProjectId) throw new Error('Project memory is unavailable without an active project');
    return { scopeType: MemoryScopeType.PROJECT, scopeId: activeProjectId };
  }

  private async assertMemoryAccess(id: UUID, activeProjectId?: string | null): Promise<void> {
    const memory = await this.memoryRepository.findMemoryById(id);
    if (!memory) throw new Error(`Memory not found: ${id}`);
    if (memory.scopeType === MemoryScopeType.USER) {
      const expected = await this.authoritativeScope(MemoryScopeType.USER);
      if (memory.scopeId !== expected.scopeId) throw new Error('This private memory belongs to another account');
    }
    if (memory.scopeType === MemoryScopeType.PROJECT && (!activeProjectId || memory.scopeId !== activeProjectId)) {
      throw new Error('This memory is outside the active project');
    }
  }

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'query_memories',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Perform a targeted search over granular MemPalace memory entries. ' +
          'MemPalace stores long-term knowledge in private user and shared project scopes. ' +
          'Granular memories are NOT automatically injected into agent prompts; use this tool when you need to retrieve specific background information, past decisions, or documentation relevant to your current task.',
        parametersSchema: {
          type: 'object',
          properties: {
            scopeType: {
              type: 'string',
              enum: Object.values(MemoryScopeType),
              description: 'Constrain search to "user" or "project".',
            },
            scopeId: { type: 'string', description: 'The unique ID of the target scope (e.g., specific project ID).' },
            search: { type: 'string', description: 'Semantic or keyword search query to match against memory titles or content.' },
            active: { type: 'boolean', description: 'Filter by activation status. Defaults to true.' },
          },
        },
        execute: async ({
          scopeType,
          scopeId,
          search,
          active,
          __activeProjectId,
        }: {
          scopeType?: MemoryScopeType;
          scopeId?: string | null;
          search?: string;
          active?: boolean;
          __activeProjectId?: string | null;
        }) => {
          const scope = await this.authoritativeScope(scopeType ?? MemoryScopeType.USER, scopeId, __activeProjectId);
          const memories = await this.queryMemoriesUseCase.execute({
            ...scope,
            search,
            active: active ?? true,
          });
          return WorkspaceToolResultHelper.build('memories', 'listed', { extra: { count: memories.length, memories } });
        },
      },
      {
        name: 'search_memories',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Alias for query_memories — search granular MemPalace memory entries by scope and keyword. ' +
          'Use when you need background facts, past decisions, or documentation not already in the prompt.',
        parametersSchema: {
          type: 'object',
          properties: {
            scopeType: {
              type: 'string',
              enum: Object.values(MemoryScopeType),
              description: 'Constrain search to "user" or "project".',
            },
            scopeId: { type: 'string', description: 'The unique ID of the target scope (e.g., specific project ID).' },
            search: { type: 'string', description: 'Semantic or keyword search query to match against memory titles or content.' },
            active: { type: 'boolean', description: 'Filter by activation status. Defaults to true.' },
          },
        },
        execute: async (input: {
          scopeType?: MemoryScopeType;
          scopeId?: string | null;
          search?: string;
          active?: boolean;
          __activeProjectId?: string | null;
        }) => {
          const scope = await this.authoritativeScope(input.scopeType ?? MemoryScopeType.USER, input.scopeId, input.__activeProjectId);
          const memories = await this.queryMemoriesUseCase.execute({
            ...scope,
            search: input.search,
            active: input.active ?? true,
          });
          return WorkspaceToolResultHelper.build('memories', 'searched', { extra: { count: memories.length, memories } });
        },
      },
      {
        name: 'create_memory',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Persist a new granular memory entry in MemPalace. ' +
          'Use this to "save" important facts, user preferences, or task outcomes that should be available for future retrieval. ' +
          'Granular memories are accessible via query_memories and are ideal for high-volume context that should not be forced into every prompt.',
        parametersSchema: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'A concise, searchable label for the memory.' },
            content: { type: 'string', description: 'The detailed factual information or context to be stored.' },
            scopeType: {
              type: 'string',
              enum: Object.values(MemoryScopeType),
              description: 'The context level this memory belongs to (e.g., "user" for global, "project" for workspace-specific).',
            },
            scopeId: { type: 'string', description: 'The UUID of the specific scope instance.' },
            tags: { type: 'array', items: { type: 'string' }, description: 'Categorization labels for better discovery.' },
            source: { type: 'string', description: 'Identifier for the origin of this memory (e.g., "Manual", "TaskOutput").' },
          },
          required: ['title', 'content', 'scopeType'],
        },
        execute: async (input: {
          title: string;
          content: string;
          scopeType: MemoryScopeType;
          scopeId?: string;
          tags?: string[];
          source?: string;
          __activeProjectId?: string | null;
        }) => {
          const scope = await this.authoritativeScope(input.scopeType, input.scopeId, input.__activeProjectId);
          const memory = await this.createMemoryUseCase.execute({ ...input, ...scope });
          return WorkspaceToolResultHelper.build('memory', 'created', { id: memory.id, name: memory.title });
        },
      },
      {
        name: 'update_memory',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Modify or toggle the status of an existing granular memory entry. ' +
          'Allows updating the title, content, or tags to maintain accuracy as project context evolves.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'The unique identifier (UUID) of the memory to update.' },
            title: { type: 'string', description: 'Updated title.' },
            content: { type: 'string', description: 'Updated content.' },
            tags: { type: 'array', items: { type: 'string' }, description: 'Updated tags.' },
            active: { type: 'boolean', description: 'Toggle whether this memory is discoverable in active searches.' },
          },
          required: ['id'],
        },
        execute: async (input: { id: string; title?: string; content?: string; tags?: string[]; active?: boolean; __activeProjectId?: string | null }) => {
          await this.assertMemoryAccess(input.id as UUID, input.__activeProjectId);
          const memory = await this.updateMemoryUseCase.execute({ ...input, id: input.id as UUID });
          return WorkspaceToolResultHelper.build('memory', 'updated', { id: memory.id, name: memory.title });
        },
      },
      {
        name: 'delete_memory',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Permanently remove a memory entry from MemPalace. This action is irreversible.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'The unique identifier of the memory to delete.' },
          },
          required: ['id'],
        },
        execute: async ({ id, __activeProjectId }: { id: string; __activeProjectId?: string | null }) => {
          await this.assertMemoryAccess(id as UUID, __activeProjectId);
          await this.memoryRepository.deleteMemory(id as UUID);
          return WorkspaceToolResultHelper.build('memory', 'deleted', { id });
        },
      },
      {
        name: 'query_memory_profiles',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Retrieve principal memory profiles (Memory Profiles). ' +
          'Unlike granular memories, Memory Profiles represent the "Core Identity" or "Essential Context" for a scope. ' +
          'The content of an active Memory Profile is AUTOMATICALLY injected into the system prompts of agents operating within that scope.',
        parametersSchema: {
          type: 'object',
          properties: {
            scopeType: { type: 'string', enum: Object.values(MemoryScopeType), description: 'Scope type to inspect.' },
            scopeId: { type: 'string', description: 'Optional specific scope instance ID.' },
          },
        },
        execute: async ({ scopeType, scopeId, __activeProjectId }: { scopeType?: MemoryScopeType; scopeId?: string; __activeProjectId?: string | null }) => {
          const scope = await this.authoritativeScope(scopeType ?? MemoryScopeType.USER, scopeId, __activeProjectId);
          const profiles = await this.queryMemoryProfilesUseCase.execute(scope);
          return WorkspaceToolResultHelper.build('memory_profiles', 'listed', { extra: { count: profiles.length, profiles } });
        },
      },
      {
        name: 'update_memory_profile',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Create or overwrite a principal memory profile (Memory Profile). ' +
          'Use this to define the principal profile for one exact user or project scope. ' +
          'Active profile content is injected into every relevant agent prompt, making it the most powerful way to control behavior at scale.',
        parametersSchema: {
          type: 'object',
          properties: {
            scopeType: { type: 'string', enum: [MemoryScopeType.USER, MemoryScopeType.PROJECT] },
            scopeId: { type: 'string', description: 'The exact authenticated user or active project UUID.' },
            content: { type: 'string', description: 'The comprehensive instruction set or context to be injected.' },
            active: { type: 'boolean', description: 'Whether this profile should be currently active and injected.' },
            source: { type: 'string', description: 'Optional origin identifier.' },
          },
          required: ['scopeType', 'content'],
        },
        execute: async (input: {
          scopeType: MemoryScopeType;
          scopeId?: string;
          content: string;
          active?: boolean;
          source?: string;
          __activeProjectId?: string | null;
        }) => {
          const scope = await this.authoritativeScope(input.scopeType, input.scopeId, input.__activeProjectId);
          const profile = await this.upsertMemoryProfileUseCase.execute({
            ...input,
            ...scope,
            updatedBy: 'memory-manager',
          });
          return WorkspaceToolResultHelper.build('memory_profile', 'updated', { id: profile.id, name: profile.scopeType });
        },
      },
    ]);
  }
}
