import { deepStrictEqual, equal, ok } from 'node:assert/strict';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { createPersistedRuntimeHarness } from '../../../fixtures/cognitive-runtime/persisted-runtime-harness';

const harness = await createPersistedRuntimeHarness();
try {
  let agentId: UUID | undefined;
  for (const strategy of Object.values(ExecutionStrategy)) {
    const result = await harness.run({ strategy, agentId });
    agentId ??= result.storedAgent.id;
    equal(result.storedAgent.id, agentId);
    equal(result.storedAgent.executionStrategy, strategy);
    equal(result.assistant?.lifecycleStatus, 'completed');
    equal(result.toolEffects, 1);
    deepStrictEqual(result.effect, { enabled: true, count: 2 });
    equal(harness.stub.modelRequests.length, strategy === ExecutionStrategy.SYSTEM_1_FIRST || strategy === ExecutionStrategy.SYSTEM_1_ONLY ? 0 : 2);
    equal(harness.stub.requests.length === 0, strategy === ExecutionStrategy.SYSTEM_2_ONLY);
    ok(result.assistant?.streamParts?.some((part) => part.type === 'tool-result' && part.toolName === 'record_status'));
    console.log(
      JSON.stringify({
        strategy,
        agentId,
        status: 'PASS',
        toolEffects: result.toolEffects,
        jevRequests: harness.stub.requests.length,
        generativeRequests: harness.stub.modelRequests.length,
      }),
    );
  }
} finally {
  await harness.close();
}
