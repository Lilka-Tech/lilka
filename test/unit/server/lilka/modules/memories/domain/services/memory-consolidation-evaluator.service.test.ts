import { describe, expect, it, mock } from 'bun:test';
import { MemoryConsolidationEvaluatorService } from '@/server/lilka/memories/domain/services/memory-consolidation-evaluator.service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const projectId = '00000000-0000-0000-0000-000000000002';

function createService(overrides: Record<string, any> = {}) {
  const config = {
    agentId: '00000000-0000-0000-0000-000000000009',
    model: { name: 'test-model', provider: { name: 'fake' } },
    systemPrompt: 'Manage memories.',
  };
  const managementConfig = {
    query: mock(async () => config),
    ...overrides.managementConfig,
  };
  const managementAi = {
    generateText: mock(async () => '## Response style\n- Prefer direct, technical answers.'),
    ...overrides.managementAi,
  };
  const repository = {
    queryMemories: mock(async () => [
      {
        id: '00000000-0000-0000-0000-000000000010',
        title: 'Direct answers',
        content: 'The user prefers direct, technical answers.',
        tags: ['style'],
      },
    ]),
    findProfile: mock(async () => ({ content: '', active: true })),
    upsertProfile: mock(async (input: any) => ({
      id: '00000000-0000-0000-0000-000000000011',
      scopeType: input.scopeType,
      scopeId: input.scopeId ?? null,
      content: input.content,
    })),
    ...overrides.repository,
  };

  const service = new MemoryConsolidationEvaluatorService(createPinoLoggerMock() as any, managementConfig as any, managementAi as any, repository as any);

  return { service, managementAi, repository };
}

describe('MemoryConsolidationEvaluatorService', () => {
  it('consolidates granular memories into the principal profile for a scope', async () => {
    const { service, managementAi, repository } = createService();

    const result = await service.consolidateScope({ scopeType: MemoryScopeType.PROJECT, scopeId: projectId });

    expect(managementAi.generateText).toHaveBeenCalledWith(
      expect.objectContaining({
        userPrompt: expect.stringContaining('principal project profile'),
      }),
    );
    expect(repository.upsertProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        scopeType: MemoryScopeType.PROJECT,
        scopeId: projectId,
        content: '## Response style\n- Prefer direct, technical answers.',
        source: 'memory-manager.consolidation',
        updatedBy: 'memory-manager',
      }),
    );
    expect(result).toEqual({
      processed: true,
      changes: [expect.objectContaining({ type: 'profile-updated', scopeType: MemoryScopeType.PROJECT, scopeId: projectId })],
    });
  });

  it('does not update the profile when the model returns NO_CHANGE', async () => {
    const { service, repository } = createService({
      managementAi: { generateText: mock(async () => '<NO_CHANGE>') },
    });

    const result = await service.consolidateScope({ scopeType: MemoryScopeType.PROJECT, scopeId: projectId });

    expect(repository.upsertProfile).not.toHaveBeenCalled();
    expect(result).toEqual({ processed: true, changes: [] });
  });

  it('does not consolidate user, agent, or agency profiles', async () => {
    const { service, managementAi, repository } = createService();

    const result = await service.consolidateScope({ scopeType: MemoryScopeType.AGENT, scopeId: projectId });

    expect(result).toEqual({ processed: true, changes: [], skippedReason: 'project-scope-required' });
    expect(managementAi.generateText).not.toHaveBeenCalled();
    expect(repository.queryMemories).not.toHaveBeenCalled();
  });
});
