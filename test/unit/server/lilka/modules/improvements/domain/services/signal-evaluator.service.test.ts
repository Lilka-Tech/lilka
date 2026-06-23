import { beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import { ImprovementSignalType } from '@/server/shared/enums/improvements/improvement-signal-type.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

let SignalEvaluatorService: any;
const signalEvaluatorModulePath = '@/server/lilka/improvements/domain/services/signal-evaluator.service';

const signal = {
  id: '00000000-0000-0000-0000-000000000001',
  type: ImprovementSignalType.USER_CORRECTION,
  scopeType: MemoryScopeType.AGENT,
  scopeId: '00000000-0000-0000-0000-000000000002',
  content: 'The prompt missed the project convention.',
  source: 'test',
  conversationId: '00000000-0000-0000-0000-000000000003',
  metadata: { field: 'systemPrompt' },
};

function makeService(overrides: Record<string, any> = {}) {
  const repository = {
    findUnprocessedSignals: mock(async () => [signal]),
    querySignals: mock(async () => [signal]),
    markSignalsAsProcessed: mock(async () => undefined),
    resolvePolicy: mock(async () => ({ evaluationEnabled: true })),
    ...overrides.repository,
  };
  const evaluationConfig = {
    query: mock(async () => ({
      model: { name: 'test-model', provider: { name: 'fake' } },
      systemPrompt: 'Evaluate signals.',
      temperature: 0.2,
      reasoningEffort: null,
    })),
    ...overrides.evaluationConfig,
  };
  const evaluationAi = {
    run: mock(async () => undefined),
    ...overrides.evaluationAi,
  };
  const proposals = overrides.proposals ?? [{ id: '00000000-0000-0000-0000-000000000004', title: 'Update prompt' }];
  const evaluatorToolSet = {
    build: mock(() => ({ tools: {}, proposals })),
    ...overrides.evaluatorToolSet,
  };
  const evaluatorContext = {
    queryConversationHistory: mock(async () => [
      { role: 'user', content: 'Please follow the project convention.', createdAt: new Date('2026-06-01T10:00:00.000Z') },
      { role: 'assistant', content: 'I missed the convention.', createdAt: new Date('2026-06-01T10:01:00.000Z') },
    ]),
    queryAgentDetails: mock(async () => ({
      id: signal.scopeId,
      name: 'Implementation Agent',
      description: 'Implements project changes',
      type: 'internal',
      systemPrompt: 'Current prompt without project convention context.',
      temperature: 0.2,
      reasoningEffort: 0.5,
    })),
    queryAgents: mock(async () => []),
    querySkillFiles: mock(async () => []),
    querySkills: mock(async () => []),
    queryMemories: mock(async () => [{ id: 'memory-1', title: 'Project convention', content: 'Use repo-local patterns first.', active: true }]),
    ...overrides.evaluatorContext,
  };

  const userSettingsService = {
    execute: mock(async () => ({ defaultTimeout: 120_000 })),
    ...overrides.userSettingsService,
  };

  const service = new SignalEvaluatorService(
    createPinoLoggerMock() as any,
    evaluationConfig as any,
    evaluationAi as any,
    repository as any,
    evaluatorToolSet as any,
    evaluatorContext as any,
    userSettingsService as any,
  );
  return { service, repository, evaluationConfig, evaluationAi, evaluatorToolSet, evaluatorContext, proposals, userSettingsService };
}

describe('SignalEvaluatorService', () => {
  beforeAll(async () => {
    ({ SignalEvaluatorService } = await import(signalEvaluatorModulePath));
  });

  beforeEach(() => {
    mock.restore();
  });

  it('runs the evaluator through the injected AI port and marks processed signals', async () => {
    const { service, repository, evaluationAi, evaluatorToolSet, evaluatorContext, proposals } = makeService();

    const result = await service.evaluateConversation(signal.conversationId as any);

    expect(result).toEqual(proposals);
    expect(evaluatorToolSet.build).toHaveBeenCalledWith(signal.scopeType, signal.scopeId, signal.id);
    expect(evaluationAi.run).toHaveBeenCalledWith(
      expect.objectContaining({
        userPrompt: expect.stringContaining('The prompt missed the project convention.'),
        maxSteps: 15,
        timeoutMs: 120_000,
      }),
    );
    expect(evaluationAi.run.mock.calls[0]?.[0].userPrompt).toContain('## Context packet');
    expect(evaluationAi.run.mock.calls[0]?.[0].userPrompt).toContain('Current systemPrompt:');
    expect(evaluationAi.run.mock.calls[0]?.[0].userPrompt).toContain('Use repo-local patterns first.');
    expect(evaluatorContext.queryConversationHistory).toHaveBeenCalledWith(signal.conversationId);
    expect(evaluatorContext.queryAgentDetails).toHaveBeenCalledWith(signal.scopeId);
    expect(repository.markSignalsAsProcessed).toHaveBeenCalledWith([signal.id]);
  });

  it('returns no proposals and leaves signals unprocessed when the injected AI port fails', async () => {
    const { service, repository } = makeService({
      proposals: [],
      evaluationAi: {
        run: mock(async () => {
          throw new Error('provider unavailable');
        }),
      },
    });

    const result = await service.evaluateSignal(signal as any);

    expect(result).toEqual([]);
    expect(repository.markSignalsAsProcessed).not.toHaveBeenCalled();
  });

  it('marks signals processed when evaluation fails after proposals were submitted', async () => {
    const submittedProposals = [{ id: '00000000-0000-0000-0000-000000000004', title: 'Update prompt' }];
    const { service, repository } = makeService({
      proposals: submittedProposals,
      evaluationAi: {
        run: mock(async () => {
          throw new Error('stream failed after tool execution');
        }),
      },
    });

    const result = await service.evaluateSignal(signal as any);

    expect(result).toEqual(submittedProposals);
    expect(repository.markSignalsAsProcessed).toHaveBeenCalledWith([signal.id]);
  });

  it('skips evaluation when the injected config port has no model configuration', async () => {
    const { service, repository, evaluationAi, evaluatorToolSet } = makeService({
      evaluationConfig: { query: mock(async () => null) },
    });

    const result = await service.evaluateSignal(signal as any);

    expect(result).toEqual([]);
    expect(evaluatorToolSet.build).not.toHaveBeenCalled();
    expect(evaluationAi.run).not.toHaveBeenCalled();
    expect(repository.markSignalsAsProcessed).not.toHaveBeenCalled();
  });
});
