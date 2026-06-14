import { describe, expect, it, mock } from 'bun:test';
import { MemoryExtractionToolSetAdapter } from '@/server/lilka/memories/outbound/adapters/memory-extraction-tool-set.adapter';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

const conversationId = '00000000-0000-0000-0000-000000000001';
const agentId = '00000000-0000-0000-0000-000000000002';
const projectId = '00000000-0000-0000-0000-000000000003';
const agencyId = '00000000-0000-0000-0000-000000000004';

const scopes = [
  { scopeType: MemoryScopeType.USER, scopeId: null, label: 'Usuário / global', reason: 'User preferences' },
  { scopeType: MemoryScopeType.PROJECT, scopeId: projectId, label: 'Projeto', reason: 'Project context' },
  { scopeType: MemoryScopeType.AGENCY, scopeId: agencyId, label: 'Agência', reason: 'Agency workflow' },
  { scopeType: MemoryScopeType.AGENT, scopeId: agentId, label: 'Agente', reason: 'Agent behavior' },
];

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
      { deleteMemory: async () => undefined } as any,
    );

    const { tools, changes } = adapter.build({ conversationId: conversationId as any, agentId: agentId as any, projectId: projectId as any, scopes });
    const result = await (tools as any).create_memory.execute({
      title: 'Resposta direta',
      content: 'O usuário prefere respostas diretas.',
      scopeType: MemoryScopeType.USER,
      tags: ['preference'],
    });

    expect(result).toMatchObject({ success: true, title: 'Resposta direta' });
    expect(createMemoryUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Resposta direta',
        scopeType: MemoryScopeType.USER,
        source: `memory-manager.conversation.${conversationId}`,
        metadata: expect.objectContaining({ conversationId, agentId, projectId }),
      }),
    );
    expect(changes).toEqual([
      expect.objectContaining({
        type: 'memory-created',
        title: 'Resposta direta',
        scopeType: MemoryScopeType.USER,
      }),
    ]);
  });

  it('creates contextual memories for every active scope with scoped metadata', async () => {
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
      { deleteMemory: async () => undefined } as any,
    );

    const { tools, changes } = adapter.build({
      conversationId: conversationId as any,
      agentId: agentId as any,
      agencyId: agencyId as any,
      projectId: projectId as any,
      scopes,
    });

    const result = await (tools as any).create_contextual_memories.execute({
      memories: [
        { scopeType: MemoryScopeType.USER, title: 'Resposta direta', content: 'O usuário prefere respostas diretas.' },
        { scopeType: MemoryScopeType.PROJECT, scopeId: projectId, title: 'Resposta direta', content: 'Neste projeto, respostas devem preservar paths.' },
        { scopeType: MemoryScopeType.AGENCY, scopeId: agencyId, title: 'Resposta direta', content: 'Nesta agência, resumir validações por etapa.' },
        { scopeType: MemoryScopeType.AGENT, scopeId: agentId, title: 'Resposta direta', content: 'Este agente deve responder de forma direta.' },
      ],
    });

    expect(result.created).toHaveLength(4);
    expect(createMemoryUseCase.execute).toHaveBeenCalledTimes(4);
    expect(createMemoryUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        scopeType: MemoryScopeType.AGENCY,
        scopeId: agencyId,
        metadata: expect.objectContaining({ conversationId, agentId, agencyId, projectId, scopeReason: 'Agency workflow' }),
      }),
    );
    expect(changes).toEqual([
      expect.objectContaining({ type: 'memory-created', scopeType: MemoryScopeType.USER }),
      expect.objectContaining({ type: 'memory-created', scopeType: MemoryScopeType.PROJECT, scopeId: projectId }),
      expect.objectContaining({ type: 'memory-created', scopeType: MemoryScopeType.AGENCY, scopeId: agencyId }),
      expect.objectContaining({ type: 'memory-created', scopeType: MemoryScopeType.AGENT, scopeId: agentId }),
    ]);
  });

  it('updates principal agent memory profiles and records the change', async () => {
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

    const { tools, changes } = adapter.build({ conversationId: conversationId as any, agentId: agentId as any, projectId: projectId as any, scopes });
    await (tools as any).update_memory_profile.execute({
      scopeType: MemoryScopeType.AGENT,
      scopeId: agentId,
      content: 'Prefer focused validation before broad checks.',
    });

    expect(upsertMemoryProfileUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        scopeType: MemoryScopeType.AGENT,
        scopeId: agentId,
        updatedBy: 'memory-manager',
        source: `memory-manager.conversation.${conversationId}`,
      }),
    );
    expect(changes).toEqual([
      expect.objectContaining({
        type: 'profile-updated',
        scopeType: MemoryScopeType.AGENT,
        scopeId: agentId,
      }),
    ]);
  });
});
