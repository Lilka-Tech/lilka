import { externalLoopIncompatibleOperations } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-engine-capabilities';
import { assertConfiguredInvocation } from '@/server/shared/modules/ai/cognitive-execution-policy';
import { CognitiveOperationUnsupportedError } from '@/server/shared/modules/ai/cognitive-operation-error';
import { assertSystem2Allowed } from '@/server/shared/modules/ai/system2-execution-policy';
import type { CognitiveEngineRef, CognitivePolicy } from '@/server/shared/types/cognitive-policy';

/** Check actual process/connection entry points, including callers outside the streaming wrapper. */
export function assertAcpCognitiveInvocation(policy?: CognitivePolicy | null): CognitiveEngineRef | undefined {
  assertSystem2Allowed('acp_transport');
  const invocation = assertConfiguredInvocation();
  if (policy && !invocation) throw new CognitiveOperationUnsupportedError('loop', 'unconfigured_invocation');
  if (invocation && (invocation.engine.kind !== 'acp' || invocation.operation !== 'loop')) {
    throw new CognitiveOperationUnsupportedError(invocation.operation, 'acp_requires_external_loop', invocation.engine);
  }
  if (policy && invocation) {
    const engine = invocation.engine;
    if (policy.controller !== 'generative') throw new CognitiveOperationUnsupportedError('loop', 'acp_requires_external_loop', engine);
    if (policy.deniedEngines.some((denied) => denied.kind === engine.kind && denied.id === engine.id)) {
      throw new CognitiveOperationUnsupportedError('loop', 'engine_denied', engine);
    }
    if (!policy.routes.loop?.engines.some((configured) => configured.kind === engine.kind && configured.id === engine.id)) {
      throw new CognitiveOperationUnsupportedError('loop', 'engine_not_configured', engine);
    }
    const incompatible = externalLoopIncompatibleOperations(policy);
    if (incompatible.length) throw new CognitiveOperationUnsupportedError('loop', `external_loop_cannot_apply:${incompatible.join(',')}`, engine);
  }
  return invocation?.engine;
}
