import { describe, expect, it, mock } from 'bun:test';
import { MemoryExtractionEvaluatorService } from '@/server/lilka/memories/domain/services/memory-extraction-evaluator.service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const conversationId = '00000000-0000-0000-0000-000000000001';
const agentId = '00000000-0000-0000-0000-000000000002';
const projectId = '00000000-0000-0000-0000-000000000003';
const agencyId = '00000000-0000-0000-0000-000000000004';

function createService(overrides: Record<string, any> = {}) {
  const config = {
    agentId: '00000000-0000-0000-0000-000000000009',
    model: { name: 'test-model', provider: { name: 'fake' } },
    systemPrompt: 'Manage memories.',
    temperature: 0.2,
    reasoningEffort: null,
  };
  const managementConfig = {
    query: mock(async () => config),
    ...overrides.managementConfig,
  };
  const managementAi = {
    run: mock(async () => undefined),
    ...overrides.managementAi,
  };
  const context = {
    queryConversation: mock(async () => ({
      id: conversationId,
      title: 'Memory chat',
      kind: 'agent',
      surface: 'chat',
      targetId: agentId,
      targetName: 'Assistente Geral',
      projectId,
      createdAt: new Date('2026-06-09T10:00:00.000Z'),
      updatedAt: new Date('2026-06-09T10:05:00.000Z'),
    })),
    queryConversationHistory: mock(async () => [
      { role: 'user', content: 'Prefiro respostas diretas.', createdAt: new Date('2026-06-09T10:00:00.000Z') },
      { role: 'assistant', content: 'Entendido.', createdAt: new Date('2026-06-09T10:01:00.000Z') },
    ]),
    queryAgencyAgents: mock(async () => []),
    ...overrides.context,
  };
  const changes = overrides.changes ?? [{ type: 'profile-updated', scopeType: MemoryScopeType.PROJECT, scopeId: projectId }];
  const toolSet = {
    build: mock(() => ({ tools: { finish_memory_extraction: {} }, changes })),
    ...overrides.toolSet,
  };

  const service = new MemoryExtractionEvaluatorService(
    createPinoLoggerMock() as any,
    managementConfig as any,
    managementAi as any,
    context as any,
    toolSet as any,
  );

  return { service, config, managementConfig, managementAi, context, toolSet, changes };
}

describe('MemoryExtractionEvaluatorService', () => {
  it('runs private user and shared project extraction as isolated passes', async () => {
    const userId = '00000000-0000-0000-0000-000000000005';
    const otherUserId = '00000000-0000-0000-0000-000000000006';
    const builds: any[] = [];
    const { service, managementAi } = createService({
      context: {
        queryConversationHistory: mock(async () => [
          { role: 'user', content: 'I prefer concise answers.', actorUserId: userId, createdAt: new Date('2026-06-09T10:00:00.000Z') },
          { role: 'assistant', content: 'For this user.', actorUserId: userId, createdAt: new Date('2026-06-09T10:01:00.000Z') },
          { role: 'user', content: 'Another private author.', actorUserId: otherUserId, createdAt: new Date('2026-06-09T10:02:00.000Z') },
        ]),
      },
      toolSet: {
        build: mock((input: any) => {
          builds.push(input);
          return { tools: {}, changes: [] };
        }),
      },
      changes: [],
    });

    await service.evaluateConversation(conversationId as any);

    expect(builds.map((input) => input.scopes[0])).toEqual([
      expect.objectContaining({ scopeType: MemoryScopeType.USER, scopeId: userId }),
      expect.objectContaining({ scopeType: MemoryScopeType.USER, scopeId: otherUserId }),
      expect.objectContaining({ scopeType: MemoryScopeType.PROJECT, scopeId: projectId }),
    ]);
    const prompts = (managementAi.run as ReturnType<typeof mock>).mock.calls.map((call) => (call[0] as any).userPrompt as string);
    expect(prompts[0]).not.toContain('Another private author.');
    expect(prompts[2]).toContain('Another private author.');
  });

  it('runs Memory Manager against the conversation and returns recorded memory changes', async () => {
    const { service, managementAi, toolSet, changes } = createService();

    const result = await service.evaluateConversation(conversationId as any);

    expect(result).toEqual({ processed: true, changes });
    expect(toolSet.build).toHaveBeenCalledWith({
      conversationId,
      agentId,
      agencyId: null,
      projectId,
      scopes: [expect.objectContaining({ scopeType: MemoryScopeType.PROJECT, scopeId: projectId })],
    });
    expect(managementAi.run).toHaveBeenCalledWith(
      expect.objectContaining({
        userPrompt: expect.stringContaining('canonical project-memory curation policy'),
        maxSteps: 30,
      }),
    );
  });

  it('keeps agency conversations restricted to their persisted project scope', async () => {
    const { service, toolSet } = createService({
      context: {
        queryConversation: mock(async () => ({
          id: conversationId,
          title: 'Agency chat',
          kind: 'agency',
          surface: 'chat',
          targetId: agencyId,
          targetName: 'Feature Development',
          projectId,
          createdAt: new Date('2026-06-09T10:00:00.000Z'),
          updatedAt: new Date('2026-06-09T10:05:00.000Z'),
        })),
      },
    });

    await service.evaluateConversation(conversationId as any);

    expect(toolSet.build).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: null,
        agencyId,
        projectId,
        scopes: [expect.objectContaining({ scopeType: MemoryScopeType.PROJECT, scopeId: projectId })],
      }),
    );
  });

  it('skips conversations without a project instead of writing global memory', async () => {
    const { service, managementAi, toolSet } = createService({
      context: {
        queryConversation: mock(async () => ({
          id: conversationId,
          title: 'Global chat',
          kind: 'agent',
          surface: 'chat',
          targetId: agentId,
          targetName: 'Assistente Geral',
          projectId: null,
          createdAt: new Date('2026-06-09T10:00:00.000Z'),
          updatedAt: new Date('2026-06-09T10:05:00.000Z'),
        })),
      },
    });

    const result = await service.evaluateConversation(conversationId as any);

    expect(result).toEqual({ processed: true, changes: [], skippedReason: 'memory-scope-missing' });
    expect(toolSet.build).not.toHaveBeenCalled();
    expect(managementAi.run).not.toHaveBeenCalled();
  });

  it('skips extraction when Memory Manager has no model configuration', async () => {
    const { service, managementAi, toolSet } = createService({
      managementConfig: { query: mock(async () => null) },
    });

    const result = await service.evaluateConversation(conversationId as any);

    expect(result).toEqual({ processed: false, changes: [], skippedReason: 'memory-manager-model-missing' });
    expect(toolSet.build).not.toHaveBeenCalled();
    expect(managementAi.run).not.toHaveBeenCalled();
  });

  it('treats a failed run as processed when tools already wrote memory changes', async () => {
    const { service, changes } = createService({
      managementAi: {
        run: mock(async () => {
          throw new Error('stream failed after tool call');
        }),
      },
    });

    const result = await service.evaluateConversation(conversationId as any);

    expect(result).toEqual({ processed: true, changes, skippedReason: expect.stringContaining('partial-failure') });
  });
});
