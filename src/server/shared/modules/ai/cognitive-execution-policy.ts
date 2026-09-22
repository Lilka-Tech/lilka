import { AsyncLocalStorage } from 'node:async_hooks';
import { type CognitiveEngineRef, type CognitiveOperation, type CognitivePolicy, parseRuntimeCognitivePolicy } from '../../types/cognitive-policy';
import { CognitiveOperationUnsupportedError } from './cognitive-operation-error';

type Invocation = { engine: CognitiveEngineRef; operation: CognitiveOperation };
type PolicyScope = { policy?: CognitivePolicy; denied: ReadonlySet<string>; invocation?: Invocation };
const cognitiveScope = new AsyncLocalStorage<PolicyScope>();
const key = (engine: CognitiveEngineRef) => `${engine.kind}:${engine.id}`;

function enterPolicy<T>(policy: CognitivePolicy | undefined, inherited: ReadonlySet<string>, operation: () => T): T {
  const parent = cognitiveScope.getStore();
  if (!policy && parent?.policy) throw new CognitiveOperationUnsupportedError('loop', 'child_policy_required');
  const denied = new Set([...inherited, ...(parent?.denied ?? []), ...(policy?.deniedEngines.map(key) ?? [])]);
  return cognitiveScope.run({ policy, denied }, operation);
}

/** Every Agent has its own immutable policy snapshot; ancestor deny restrictions only accumulate. */
export function withCognitivePolicy<T>(policy: CognitivePolicy | null | undefined, operation: () => T): T {
  return enterPolicy(policy ? parseRuntimeCognitivePolicy(policy) : undefined, new Set(), operation);
}

/** Generator creation does not run its body: bind the snapshot to next/return/throw, too. */
export function bindCognitivePolicy<Y, R>(policy: CognitivePolicy | null | undefined, stream: AsyncGenerator<Y, R, unknown>): AsyncGenerator<Y, R, unknown> {
  const snapshot = policy ? parseRuntimeCognitivePolicy(policy) : undefined;
  const inherited = new Set(cognitiveScope.getStore()?.denied ?? []);
  const step = (operation: () => Promise<IteratorResult<Y, R>>) => enterPolicy(snapshot, inherited, operation);
  return {
    next: (...args) => step(() => stream.next(...args)),
    return: (value) => step(() => stream.return(value)),
    throw: (error) => step(() => stream.throw(error)),
    async [Symbol.asyncDispose]() {
      await step(() => stream.return(undefined as R));
    },
    [Symbol.asyncIterator]() {
      return this;
    },
  };
}

/** Only runtime route dispatchers open this scope, for one exact engine and operation. */
export function withConfiguredInvocation<T>(engine: CognitiveEngineRef, operation: CognitiveOperation, invoke: () => T): T {
  const scope = cognitiveScope.getStore();
  if (scope?.denied.has(key(engine))) throw new CognitiveOperationUnsupportedError(operation, 'engine_denied', engine);
  if (scope?.policy && !scope.policy.routes[operation]?.engines.some((configured) => key(configured) === key(engine))) {
    throw new CognitiveOperationUnsupportedError(operation, 'engine_not_configured', engine);
  }
  return cognitiveScope.run({ ...scope, denied: scope?.denied ?? new Set(), invocation: { engine: { ...engine }, operation } }, invoke);
}

/** Provider resolution and transport must be inside an explicitly dispatched invocation. */
export function assertConfiguredInvocation(): Invocation | undefined {
  const scope = cognitiveScope.getStore();
  const invocation = scope?.invocation;
  if (!scope?.policy) return invocation;
  if (!invocation) throw new CognitiveOperationUnsupportedError('loop', 'unconfigured_invocation');
  if (scope.denied.has(key(invocation.engine))) throw new CognitiveOperationUnsupportedError(invocation.operation, 'engine_denied', invocation.engine);
  if (!scope.policy.routes[invocation.operation]?.engines.some((engine) => key(engine) === key(invocation.engine))) {
    throw new CognitiveOperationUnsupportedError(invocation.operation, 'engine_not_configured', invocation.engine);
  }
  return invocation;
}

export function captureConfiguredEngine(): CognitiveEngineRef | undefined {
  const invocation = assertConfiguredInvocation();
  if (cognitiveScope.getStore()?.policy && invocation?.engine.kind !== 'model')
    throw new CognitiveOperationUnsupportedError(invocation?.operation ?? 'loop', 'model_engine_required', invocation?.engine);
  return invocation ? { ...invocation.engine } : undefined;
}

/** Recheck a cached instance against the current dispatch, never its resolution-time authority. */
export function assertConfiguredEngineInvocation(resolvedEngine: CognitiveEngineRef | undefined): void {
  const invocation = assertConfiguredInvocation();
  if (!cognitiveScope.getStore()?.policy) return;
  if (!invocation) throw new CognitiveOperationUnsupportedError('loop', 'unconfigured_invocation');
  if (!resolvedEngine) throw new CognitiveOperationUnsupportedError(invocation.operation, 'engine_reference_missing', invocation.engine);
  if (key(resolvedEngine) !== key(invocation.engine))
    throw new CognitiveOperationUnsupportedError(invocation.operation, 'engine_reference_mismatch', resolvedEngine);
}
