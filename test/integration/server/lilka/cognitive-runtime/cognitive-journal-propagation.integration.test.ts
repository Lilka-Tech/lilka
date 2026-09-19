import { expect, spyOn, test } from 'bun:test';
import { JournalPartBuffer } from '@/server/lilka/execution-traces/application/services/journal-part-buffer';
import { ExecutionModelCallEntity } from '@/server/lilka/execution-traces/domain/entities/execution-model-call.entity';
import { KnowledgeContextContract } from '@/server/lilka/messages/domain/contracts/knowledge-context.contract';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { createPersistedRuntimeHarness } from '../../../../fixtures/cognitive-runtime/persisted-runtime-harness';

const warning = 'Knowledge fixture citation warning';

for (const boundary of ['tool-result', 'citation-warning'] as const) {
  test(`CRU-28/T32 rejected journal append at ${boundary} persists failure without another model attempt`, async () => {
    const harness = await createPersistedRuntimeHarness({ withProject: true });
    const failure = new Error(`Journal append rejected: ${boundary}`);
    const original = JournalPartBuffer.prototype.append;
    const append = spyOn(JournalPartBuffer.prototype, 'append').mockImplementation(function (this: JournalPartBuffer, chunk) {
      const rejects = boundary === 'tool-result' ? chunk.type === 'tool-result' : chunk.type === 'text-delta' && chunk.text === warning;
      if (!rejects) return original.call(this, chunk);
      const rejected = Promise.reject(failure);
      // Keep the deliberately unawaited pre-fix promise handled so the outcome
      // assertion, rather than the test runner's unhandled-rejection trap, proves failure.
      void rejected.catch(() => undefined);
      return rejected as never;
    });
    try {
      const fallback = await harness.db.getRepository(ModelEntity).save({
        name: 'journal-error-must-not-call-fallback',
        provider: harness.model.provider,
        supportsTools: true,
        supportsStreaming: true,
      });
      harness.app.get(KnowledgeContextContract).validateResponse = () => ({ valid: [], invalid: ['fixture-citation'], warning });
      const result = await harness.run({
        strategy: ExecutionStrategy.SYSTEM_2_ONLY,
        captureFailure: true,
        customizePolicy: (policy) => {
          policy.routes.loop!.engines.push({ kind: 'model', id: fallback.id });
          policy.routes.loop!.fallbackOn = ['error'];
          return policy;
        },
      });
      expect(result.failure).toBe(failure);
      expect(result.assistant?.lifecycleStatus).toBe('failed');
      expect(result.assistant?.completedAt).toBeNull();
      expect(result.trace?.status).toBe('failed');
      const calls = await harness.db.getRepository(ExecutionModelCallEntity).find({ where: { executionId: result.trace!.id } });
      expect(calls.map((call) => [call.backendAttempt, call.status])).toEqual([[1, 'failed']]);
      expect(result.events.some((event) => event.type === 'provider-fallback')).toBe(false);
      expect(harness.stub.modelRequests.some((request) => request.model === fallback.name)).toBe(false);
      expect(result.assistant?.streamParts?.some((part) => part.type === 'tool-call')).toBe(true);
      expect(result.toolEffects).toBe(1);
    } finally {
      append.mockRestore();
      await harness.close();
    }
  }, 20_000);
}
