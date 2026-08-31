import { Injectable } from '@nestjs/common';
import type { ToolSet } from 'ai';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import type { UUID } from '@/server/shared/types/uuid';
import { MemoryExtractionContextContract } from '../../domain/contracts/memory-extraction-context.contract';
import {
  type MemoryExtractionChange,
  MemoryExtractionToolSetContract,
  type MemoryExtractionToolSetInput,
} from '../../domain/contracts/memory-extraction-tool-set.contract';
import type { MemoryEntryEntity } from '../../domain/entities/memory-entry.entity';
import { MemoryRepository } from '../../domain/repositories/memory.repository';
import { CreateMemoryUseCase } from '../../domain/use-cases/create-memory.use-case';
import { UpdateMemoryUseCase } from '../../domain/use-cases/update-memory.use-case';
import { UpsertMemoryProfileUseCase } from '../../domain/use-cases/upsert-memory-profile.use-case';

@Injectable()
export class MemoryExtractionToolSetAdapter implements MemoryExtractionToolSetContract {
  constructor(
    private readonly context: MemoryExtractionContextContract,
    private readonly createMemoryUseCase: CreateMemoryUseCase,
    private readonly updateMemoryUseCase: UpdateMemoryUseCase,
    private readonly upsertMemoryProfileUseCase: UpsertMemoryProfileUseCase,
    private readonly memoryRepository: MemoryRepository,
  ) {}

  async build(input: MemoryExtractionToolSetInput): Promise<{ tools: ToolSet; changes: MemoryExtractionChange[] }> {
    const { jsonSchema, tool } = await loadAiRuntime();
    const changes: MemoryExtractionChange[] = [];
    const source = `memory-manager.conversation.${input.conversationId}`;
    const activeScopes = new Map(input.scopes.map((scope) => [this.scopeKey(scope.scopeType, scope.scopeId ?? null), scope]));
    if (input.scopes.length !== 1) throw new Error('Memory extraction tools require exactly one isolated scope');
    const exactScope = input.scopes[0];

    const tools: ToolSet = {
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      read_conversation_history: tool({
        description: 'Read the full message history for the conversation being extracted.',
        inputSchema: jsonSchema<Record<string, never>>({ type: 'object', properties: {} }),
        execute: async () => this.context.queryConversationHistory(input.conversationId),
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      read_agent_details: tool({
        description: 'Read the target agent details, including the current system prompt.',
        inputSchema: jsonSchema<Record<string, never>>({ type: 'object', properties: {} }),
        execute: async () => (input.agentId ? this.context.queryAgentDetails(input.agentId) : null),
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      query_memories: tool({
        description: "Query existing memories for this extraction's single isolated scope before creating duplicates.",
        inputSchema: jsonSchema<{ scopeType?: MemoryScopeType; scopeId?: string | null; search?: string; active?: boolean; take?: number }>({
          type: 'object',
          properties: {
            scopeType: { type: 'string', enum: Object.values(MemoryScopeType) },
            scopeId: { type: ['string', 'null'] },
            search: { type: 'string' },
            active: { type: 'boolean' },
            take: { type: 'number' },
          },
        }),
        execute: async ({ scopeType, scopeId, search, active, take }) => {
          const requestedScope = this.requireExactScope(exactScope, scopeType, scopeId);
          return this.context.queryMemories({
            scopeType: requestedScope.scopeType,
            scopeId: requestedScope.scopeId as UUID,
            search,
            active: active ?? true,
            take: take ?? 20,
          });
        },
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      create_memory: tool({
        description: "Create a granular memory entry in this extraction's single isolated scope.",
        inputSchema: jsonSchema<{
          title: string;
          content: string;
          scopeType: MemoryScopeType;
          scopeId?: string | null;
          tags?: string[] | null;
        }>({
          type: 'object',
          properties: {
            title: { type: 'string' },
            content: { type: 'string' },
            scopeType: { type: 'string', enum: Object.values(MemoryScopeType) },
            scopeId: { type: ['string', 'null'] },
            tags: { type: ['array', 'null'], items: { type: 'string' } },
          },
          required: ['title', 'content', 'scopeType'],
        }),
        execute: async (data) => {
          const scope = this.requireExactScope(exactScope, data.scopeType, data.scopeId);
          const memory = await this.upsertConversationMemory(
            {
              ...data,
              scopeType: scope.scopeType,
              scopeId: scope.scopeId as UUID,
              tags: data.tags ?? null,
              source,
              metadata: {
                conversationId: input.conversationId,
                agentId: input.agentId ?? null,
                projectId: input.projectId ?? null,
              },
            },
            changes,
          );
          return { success: true, id: memory.id, title: memory.title };
        },
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      create_contextual_memories: tool({
        description: "Create one or more granular memories in this extraction's single isolated scope.",
        inputSchema: jsonSchema<{
          memories: Array<{
            scopeType: MemoryScopeType;
            scopeId?: string | null;
            title: string;
            content: string;
            tags?: string[] | null;
          }>;
        }>({
          type: 'object',
          properties: {
            memories: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  scopeType: { type: 'string', enum: [exactScope.scopeType] },
                  scopeId: { type: ['string', 'null'] },
                  title: { type: 'string' },
                  content: { type: 'string' },
                  tags: { type: ['array', 'null'], items: { type: 'string' } },
                },
                required: ['scopeType', 'title', 'content'],
              },
            },
          },
          required: ['memories'],
        }),
        execute: async ({ memories }) => {
          const created: Array<{ id: UUID; title: string; scopeType: MemoryScopeType; scopeId: UUID | null }> = [];
          for (const item of memories) {
            const scope = this.requireExactScope(exactScope, item.scopeType, item.scopeId);
            const scopeId = scope.scopeId as UUID;
            const memory = await this.upsertConversationMemory(
              {
                title: item.title,
                content: item.content,
                scopeType: item.scopeType,
                scopeId,
                tags: item.tags ?? null,
                source,
                metadata: {
                  conversationId: input.conversationId,
                  agentId: input.agentId ?? null,
                  agencyId: input.agencyId ?? null,
                  projectId: input.projectId ?? null,
                  scopeLabel: scope.label,
                  scopeReason: scope.reason,
                },
              },
              changes,
            );
            created.push({ id: memory.id, title: memory.title, scopeType: memory.scopeType, scopeId: memory.scopeId ?? null });
          }
          return { success: true, created };
        },
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      update_memory: tool({
        description: 'Update an existing MemPalace memory entry.',
        inputSchema: jsonSchema<{ id: string; title?: string; content?: string; tags?: string[] | null; active?: boolean }>({
          type: 'object',
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            content: { type: 'string' },
            tags: { type: ['array', 'null'], items: { type: 'string' } },
            active: { type: 'boolean' },
          },
          required: ['id'],
        }),
        execute: async (data) => {
          await this.requireOwnedMemory(data.id as UUID, activeScopes);
          const memory = await this.updateMemoryUseCase.execute({ ...data, id: data.id as UUID, source });
          changes.push({ type: 'memory-updated', id: memory.id, title: memory.title, scopeType: memory.scopeType, scopeId: memory.scopeId ?? null });
          return { success: true, id: memory.id, title: memory.title };
        },
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      delete_memory: tool({
        description: 'Delete an outdated or incorrect MemPalace memory entry.',
        inputSchema: jsonSchema<{ id: string }>({
          type: 'object',
          properties: { id: { type: 'string' } },
          required: ['id'],
        }),
        execute: async ({ id }) => {
          await this.requireOwnedMemory(id as UUID, activeScopes);
          await this.memoryRepository.deleteMemory(id as UUID);
          changes.push({ type: 'memory-deleted', id });
          return { success: true, id };
        },
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      query_memory_profiles: tool({
        description: "Query the principal memory profile for this extraction's single isolated scope.",
        inputSchema: jsonSchema<{ scopeType?: MemoryScopeType; scopeId?: string | null }>({
          type: 'object',
          properties: {
            scopeType: { type: 'string', enum: Object.values(MemoryScopeType) },
            scopeId: { type: ['string', 'null'] },
          },
        }),
        execute: async ({ scopeType, scopeId }) => {
          const scope = this.requireExactScope(exactScope, scopeType, scopeId);
          return this.context.queryProfiles({ scopeType: scope.scopeType, scopeId: scope.scopeId as UUID });
        },
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      update_memory_profile: tool({
        description: "Create or replace the principal memory profile for this extraction's single isolated scope.",
        inputSchema: jsonSchema<{ scopeType: MemoryScopeType; scopeId?: string | null; content: string; active?: boolean }>({
          type: 'object',
          properties: {
            scopeType: { type: 'string', enum: [exactScope.scopeType] },
            scopeId: { type: ['string', 'null'] },
            content: { type: 'string' },
            active: { type: 'boolean' },
          },
          required: ['scopeType', 'content'],
        }),
        execute: async (data) => {
          const scope = this.requireExactScope(exactScope, data.scopeType, data.scopeId);
          const profile = await this.upsertMemoryProfileUseCase.execute({
            ...data,
            scopeType: scope.scopeType,
            scopeId: scope.scopeId as UUID,
            source,
            updatedBy: 'memory-manager',
          });
          changes.push({ type: 'profile-updated', id: profile.id, scopeType: profile.scopeType, scopeId: profile.scopeId ?? null });
          return { success: true, id: profile.id, scopeType: profile.scopeType, scopeId: profile.scopeId ?? null };
        },
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      finish_memory_extraction: tool({
        description: 'Finish extraction when all relevant memory writes are complete, or when no durable memory should be stored.',
        inputSchema: jsonSchema<{ summary: string; changed?: boolean }>({
          type: 'object',
          properties: {
            summary: { type: 'string' },
            changed: { type: 'boolean' },
          },
          required: ['summary'],
        }),
        execute: async (data) => ({ success: true, ...data }),
      }),
    };

    return { tools, changes };
  }

  private scopeKey(scopeType: MemoryScopeType, scopeId?: UUID | string | null): string {
    return `${scopeType}:${scopeId ?? ''}`;
  }

  private requireExactScope(
    exactScope: MemoryExtractionToolSetInput['scopes'][number] | undefined,
    requestedType?: MemoryScopeType,
    requestedId?: string | null,
  ): MemoryExtractionToolSetInput['scopes'][number] {
    if (!exactScope?.scopeId) throw new Error('Memory extraction requires an exact non-global scope');
    if (requestedType && requestedType !== exactScope.scopeType) throw new Error('Memory Manager may write only its isolated extraction scope');
    if (requestedId && requestedId !== exactScope.scopeId) throw new Error('Memory Manager may access only its isolated extraction scope');
    return exactScope;
  }

  private async requireOwnedMemory(id: UUID, activeScopes: Map<string, MemoryExtractionToolSetInput['scopes'][number]>): Promise<void> {
    const memory = await this.memoryRepository.findMemoryById(id);
    if (!memory || !activeScopes.has(this.scopeKey(memory.scopeType, memory.scopeId ?? null))) {
      throw new Error('Memory Manager may mutate only memory from its isolated extraction scope');
    }
  }

  private async upsertConversationMemory(
    data: {
      title: string;
      content: string;
      scopeType: MemoryScopeType;
      scopeId: UUID;
      tags?: string[] | null;
      source: string;
      metadata?: Record<string, unknown> | null;
    },
    changes: MemoryExtractionChange[],
  ): Promise<MemoryEntryEntity> {
    const candidates = await this.memoryRepository.queryMemories({
      scopeType: data.scopeType,
      scopeId: data.scopeId,
      query: data.title,
      take: 20,
    });
    const existing = candidates.find((memory) => memory.source === data.source && memory.title === data.title);
    if (existing) {
      if (existing.content === data.content && JSON.stringify(existing.tags ?? null) === JSON.stringify(data.tags ?? null)) return existing;
      const updated = await this.updateMemoryUseCase.execute({
        id: existing.id,
        content: data.content,
        tags: data.tags ?? null,
        metadata: data.metadata ?? null,
        active: true,
        source: data.source,
      });
      changes.push({ type: 'memory-updated', id: updated.id, title: updated.title, scopeType: updated.scopeType, scopeId: updated.scopeId ?? null });
      return updated;
    }

    const created = await this.createMemoryUseCase.execute(data);
    changes.push({ type: 'memory-created', id: created.id, title: created.title, scopeType: created.scopeType, scopeId: created.scopeId ?? null });
    return created;
  }
}
