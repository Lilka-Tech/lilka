import { Injectable } from '@nestjs/common';
import { jsonSchema, type ToolSet, tool } from 'ai';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { MemoryExtractionContextContract } from '../../domain/contracts/memory-extraction-context.contract';
import {
  type MemoryExtractionChange,
  MemoryExtractionToolSetContract,
  type MemoryExtractionToolSetInput,
} from '../../domain/contracts/memory-extraction-tool-set.contract';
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

  build(input: MemoryExtractionToolSetInput): { tools: ToolSet; changes: MemoryExtractionChange[] } {
    const changes: MemoryExtractionChange[] = [];
    const source = `memory-manager.conversation.${input.conversationId}`;
    const activeScopes = new Map(input.scopes.map((scope) => [this.scopeKey(scope.scopeType, scope.scopeId ?? null), scope]));
    const scopesByType = new Map<MemoryScopeType, MemoryExtractionToolSetInput['scopes']>();
    for (const scope of input.scopes) {
      const bucket = scopesByType.get(scope.scopeType) ?? [];
      bucket.push(scope);
      scopesByType.set(scope.scopeType, bucket);
    }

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
        description: 'Query existing MemPalace memories before creating duplicates.',
        inputSchema: jsonSchema<{ scopeType?: MemoryScopeType; scopeId?: string | null; search?: string; active?: boolean; take?: number }>({
          type: 'object',
          properties: {
            scopeType: { type: 'string', enum: Object.values(MemoryScopeType) },
            scopeId: { type: 'string', nullable: true },
            search: { type: 'string' },
            active: { type: 'boolean' },
            take: { type: 'number' },
          },
        }),
        execute: async ({ scopeType, scopeId, search, active, take }) =>
          this.context.queryMemories({
            scopeType: scopeType ?? MemoryScopeType.USER,
            scopeId: (scopeId as UUID | null | undefined) ?? null,
            search,
            active: active ?? true,
            take: take ?? 20,
          }),
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      create_memory: tool({
        description:
          'Create a new granular MemPalace memory entry for one scope. During conversation extraction, prefer create_contextual_memories so every active scope is evaluated independently.',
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
            scopeId: { type: 'string', nullable: true },
            tags: { type: 'array', items: { type: 'string' }, nullable: true },
          },
          required: ['title', 'content', 'scopeType'],
        }),
        execute: async (data) => {
          const memory = await this.createMemoryUseCase.execute({
            ...data,
            scopeId: data.scopeId ?? null,
            tags: data.tags ?? null,
            source,
            metadata: {
              conversationId: input.conversationId,
              agentId: input.agentId ?? null,
              projectId: input.projectId ?? null,
            },
          });
          changes.push({ type: 'memory-created', id: memory.id, title: memory.title, scopeType: memory.scopeType, scopeId: memory.scopeId ?? null });
          return { success: true, id: memory.id, title: memory.title };
        },
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      create_contextual_memories: tool({
        description:
          'Create granular MemPalace memories for multiple active conversation scopes in one audited operation. MANDATORY: Use this to replicate every durable lesson across all active scopes (User, Project, Agency, Agents) as applicable.',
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
                  scopeType: { type: 'string', enum: [MemoryScopeType.USER, MemoryScopeType.PROJECT, MemoryScopeType.AGENCY, MemoryScopeType.AGENT] },
                  scopeId: { type: 'string', nullable: true },
                  title: { type: 'string' },
                  content: { type: 'string' },
                  tags: { type: 'array', items: { type: 'string' }, nullable: true },
                },
                required: ['scopeType', 'title', 'content'],
              },
            },
          },
          required: ['memories'],
        }),
        execute: async ({ memories }) => {
          const created: Array<{ id: UUID; title: string; scopeType: MemoryScopeType; scopeId: UUID | null }> = [];
          const skipped: Array<{ scopeType: MemoryScopeType; scopeId: UUID | null; title: string }> = [];
          for (const item of memories) {
            const requestedScopeId = (item.scopeId as UUID | null | undefined) ?? null;
            const scope = this.resolveActiveScope(activeScopes, scopesByType, item.scopeType, requestedScopeId);
            if (!scope) {
              skipped.push({ scopeType: item.scopeType, scopeId: requestedScopeId, title: item.title });
              continue;
            }
            // Use the active scope's id (not the model-supplied one) so an
            // omitted/mismatched scopeId still lands on the correct scope.
            const scopeId = (scope.scopeId as UUID | null | undefined) ?? null;
            const memory = await this.createMemoryUseCase.execute({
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
            });
            changes.push({ type: 'memory-created', id: memory.id, title: memory.title, scopeType: memory.scopeType, scopeId: memory.scopeId ?? null });
            created.push({ id: memory.id, title: memory.title, scopeType: memory.scopeType, scopeId: memory.scopeId ?? null });
          }
          return { success: true, created, ...(skipped.length ? { skipped } : {}) };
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
            tags: { type: 'array', items: { type: 'string' }, nullable: true },
            active: { type: 'boolean' },
          },
          required: ['id'],
        }),
        execute: async (data) => {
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
          await this.memoryRepository.deleteMemory(id as UUID);
          changes.push({ type: 'memory-deleted', id });
          return { success: true, id };
        },
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      query_memory_profiles: tool({
        description: 'Query principal MemPalace memory profiles injected into prompts.',
        inputSchema: jsonSchema<{ scopeType?: MemoryScopeType; scopeId?: string | null }>({
          type: 'object',
          properties: {
            scopeType: { type: 'string', enum: Object.values(MemoryScopeType) },
            scopeId: { type: 'string', nullable: true },
          },
        }),
        execute: async ({ scopeType, scopeId }) =>
          this.context.queryProfiles({
            ...(scopeType ? { scopeType } : {}),
            ...(scopeId !== undefined ? { scopeId: (scopeId as UUID | null) ?? null } : {}),
          }),
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      update_memory_profile: tool({
        description: 'Create or update a principal MemPalace memory profile for user, project, agency, or agent scope.',
        inputSchema: jsonSchema<{ scopeType: MemoryScopeType; scopeId?: string | null; content: string; active?: boolean }>({
          type: 'object',
          properties: {
            scopeType: { type: 'string', enum: [MemoryScopeType.USER, MemoryScopeType.PROJECT, MemoryScopeType.AGENCY, MemoryScopeType.AGENT] },
            scopeId: { type: 'string', nullable: true },
            content: { type: 'string' },
            active: { type: 'boolean' },
          },
          required: ['scopeType', 'content'],
        }),
        execute: async (data) => {
          const profile = await this.upsertMemoryProfileUseCase.execute({
            ...data,
            scopeId: data.scopeId ?? null,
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

  // Resolves the active scope for a model-supplied memory item. Prefers an exact
  // scopeType+scopeId match; when the model omits or mismatches the scopeId but
  // exactly one active scope of that type exists, falls back to it so
  // project/agency/agent memories are no longer silently discarded.
  private resolveActiveScope(
    activeScopes: Map<string, MemoryExtractionToolSetInput['scopes'][number]>,
    scopesByType: Map<MemoryScopeType, MemoryExtractionToolSetInput['scopes']>,
    scopeType: MemoryScopeType,
    scopeId: UUID | null,
  ): MemoryExtractionToolSetInput['scopes'][number] | undefined {
    const exact = activeScopes.get(this.scopeKey(scopeType, scopeId));
    if (exact) return exact;
    const sameType = scopesByType.get(scopeType);
    if (sameType && sameType.length === 1) return sameType[0];
    return undefined;
  }
}
