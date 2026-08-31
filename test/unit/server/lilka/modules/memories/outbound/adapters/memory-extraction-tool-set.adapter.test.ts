import { describe, expect, it, mock } from 'bun:test';
import { MemoryExtractionToolSetAdapter } from '@/server/lilka/memories/outbound/adapters/memory-extraction-tool-set.adapter';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

const conversationId = '00000000-0000-0000-0000-000000000001';
const agentId = '00000000-0000-0000-0000-000000000002';
const projectId = '00000000-0000-0000-0000-000000000003';
const agencyId = '00000000-0000-0000-0000-000000000004';

const scopes = [{ scopeType: MemoryScopeType.PROJECT, scopeId: projectId, label: 'Projeto', reason: 'Project context' }];

describe('MemoryExtractionToolSetAdapter', () => {
  it('creates granular memories with conversation metadata and records the change', async () => {
    const createMemoryUseCase = {
      execute: mock(async (input: any) => ({
        id: '00000000-0000-0000-0000-000000000010',
        ...input,
      })),
    };
    const adapter = new MemoryExtractionToolSetAdapter(
      { queryConversationHistory: async () => [], queryAgentDetails: async () => null, queryMemories: async () => [], queryProfiles: async () => [] } as any,
      createMemoryUseCase as any,
      { execute: async () => null } as any,
      { execute: async () => null } as any,
      { queryMemories: async () => [], deleteMemory: async () => undefined } as any,
    );

    const { tools, changes } = await adapter.build({ conversationId: conversationId as any, agentId: agentId as any, projectId: projectId as any, scopes });
    const result = await (tools as any).create_memory.execute({
      title: 'Validação focada',
      content: 'O projeto executa testes focados antes da suíte ampla.',
      scopeType: MemoryScopeType.PROJECT,
      tags: ['validation'],
    });

    expect(result).toMatchObject({ success: true, title: 'Validação focada' });
    expect(createMemoryUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Validação focada',
        scopeType: MemoryScopeType.PROJECT,
        scopeId: projectId,
        source: `memory-manager.conversation.${conversationId}`,
        metadata: expect.objectContaining({ conversationId, agentId, projectId }),
      }),
    );
    expect(changes).toEqual([
      expect.objectContaining({
        type: 'memory-created',
        title: 'Validação focada',
        scopeType: MemoryScopeType.PROJECT,
      }),
    ]);
  });

  it('creates contextual memories only for the active project', async () => {
    const createMemoryUseCase = {
      execute: mock(async (input: any) => ({
        id: `memory-${input.scopeType}`,
        ...input,
      })),
    };
    const adapter = new MemoryExtractionToolSetAdapter(
      { queryConversationHistory: async () => [], queryAgentDetails: async () => null, queryMemories: async () => [], queryProfiles: async () => [] } as any,
      createMemoryUseCase as any,
      { execute: async () => null } as any,
      { execute: async () => null } as any,
      { queryMemories: async () => [], deleteMemory: async () => undefined } as any,
    );

    const { tools, changes } = await adapter.build({
      conversationId: conversationId as any,
      agentId: agentId as any,
      agencyId: agencyId as any,
      projectId: projectId as any,
      scopes,
    });

    const result = await (tools as any).create_contextual_memories.execute({
      memories: [
        { scopeType: MemoryScopeType.PROJECT, scopeId: projectId, title: 'Resposta direta', content: 'Neste projeto, respostas devem preservar paths.' },
      ],
    });

    expect(result.created).toHaveLength(1);
    expect(createMemoryUseCase.execute).toHaveBeenCalledTimes(1);
    expect(createMemoryUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        scopeType: MemoryScopeType.PROJECT,
        scopeId: projectId,
        metadata: expect.objectContaining({ conversationId, agentId, agencyId, projectId, scopeReason: 'Project context' }),
      }),
    );
    expect(changes).toEqual([expect.objectContaining({ type: 'memory-created', scopeType: MemoryScopeType.PROJECT, scopeId: projectId })]);
  });

  it('updates the principal project memory profile and records the change', async () => {
    const upsertMemoryProfileUseCase = {
      execute: mock(async (input: any) => ({
        id: '00000000-0000-0000-0000-000000000011',
        version: 2,
        active: true,
        ...input,
      })),
    };
    const adapter = new MemoryExtractionToolSetAdapter(
      { queryConversationHistory: async () => [], queryAgentDetails: async () => null, queryMemories: async () => [], queryProfiles: async () => [] } as any,
      { execute: async () => null } as any,
      { execute: async () => null } as any,
      upsertMemoryProfileUseCase as any,
      { deleteMemory: async () => undefined } as any,
    );

    const { tools, changes } = await adapter.build({ conversationId: conversationId as any, agentId: agentId as any, projectId: projectId as any, scopes });
    await (tools as any).update_memory_profile.execute({
      scopeType: MemoryScopeType.PROJECT,
      scopeId: projectId,
      content: 'Prefer focused validation before broad checks.',
    });

    expect(upsertMemoryProfileUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        scopeType: MemoryScopeType.PROJECT,
        scopeId: projectId,
        updatedBy: 'memory-manager',
        source: `memory-manager.conversation.${conversationId}`,
      }),
    );
    expect(changes).toEqual([
      expect.objectContaining({
        type: 'profile-updated',
        scopeType: MemoryScopeType.PROJECT,
        scopeId: projectId,
      }),
    ]);
  });

  it('rejects writes outside the active project scope', async () => {
    const adapter = new MemoryExtractionToolSetAdapter(
      { queryConversationHistory: async () => [], queryAgentDetails: async () => null, queryMemories: async () => [], queryProfiles: async () => [] } as any,
      { execute: async () => null } as any,
      { execute: async () => null } as any,
      { execute: async () => null } as any,
      { findMemoryById: async () => null, deleteMemory: async () => undefined } as any,
    );
    const { tools } = await adapter.build({ conversationId: conversationId as any, agentId: agentId as any, projectId: projectId as any, scopes });

    expect((tools as any).create_memory.execute({ title: 'Wrong scope', content: 'Must not be written.', scopeType: MemoryScopeType.USER })).rejects.toThrow(
      'only its isolated extraction scope',
    );
  });

  it('reuses an identical memory from the same conversation instead of duplicating it', async () => {
    const createMemoryUseCase = { execute: mock(async () => null) };
    const existing = {
      id: 'existing-memory',
      title: 'Validation rule',
      content: 'Run focused tests first.',
      scopeType: MemoryScopeType.PROJECT,
      scopeId: projectId,
      tags: ['validation'],
      source: `memory-manager.conversation.${conversationId}`,
    };
    const adapter = new MemoryExtractionToolSetAdapter(
      { queryConversationHistory: async () => [], queryAgentDetails: async () => null, queryMemories: async () => [], queryProfiles: async () => [] } as any,
      createMemoryUseCase as any,
      { execute: async () => null } as any,
      { execute: async () => null } as any,
      { queryMemories: async () => [existing], deleteMemory: async () => undefined } as any,
    );
    const { tools, changes } = await adapter.build({ conversationId: conversationId as any, projectId: projectId as any, scopes });

    const result = await (tools as any).create_memory.execute({
      title: existing.title,
      content: existing.content,
      scopeType: MemoryScopeType.PROJECT,
      tags: existing.tags,
    });

    expect(result).toMatchObject({ success: true, id: existing.id });
    expect(createMemoryUseCase.execute).not.toHaveBeenCalled();
    expect(changes).toEqual([]);
  });
});
