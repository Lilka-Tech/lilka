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
    markSignalsAsProcessed: mock(async () => undefined),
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

  const service = new SignalEvaluatorService(
    createPinoLoggerMock() as any,
    evaluationConfig as any,
    evaluationAi as any,
    repository as any,
    evaluatorToolSet as any,
  );
  return { service, repository, evaluationConfig, evaluationAi, evaluatorToolSet, proposals };
}

describe('SignalEvaluatorService', () => {
  beforeAll(async () => {
    ({ SignalEvaluatorService } = await import(signalEvaluatorModulePath));
  });

  beforeEach(() => {
    mock.restore();
  });

  it('runs the evaluator through the injected AI port and marks processed signals', async () => {
    const { service, repository, evaluationAi, evaluatorToolSet, proposals } = makeService();

    const result = await service.evaluateConversation(signal.conversationId as any);

    expect(result).toEqual(proposals);
    expect(evaluatorToolSet.build).toHaveBeenCalledWith(signal.scopeType, signal.scopeId, signal.id);
    expect(evaluationAi.run).toHaveBeenCalledWith(
      expect.objectContaining({
        userPrompt: expect.stringContaining('The prompt missed the project convention.'),
        maxSteps: 15,
      }),
    );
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
