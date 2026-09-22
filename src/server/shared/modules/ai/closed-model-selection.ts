import { AsyncLocalStorage } from 'node:async_hooks';
import { assertGenerationAllowed } from './generation-execution-policy';

const closedModelSelection = new AsyncLocalStorage<true>();

/** Only the validated decision adapter uses this scope; it supplies no tools or open output channel. */
export function withClosedModelSelection<T>(operation: () => T): T {
  return closedModelSelection.run(true, operation);
}

/** Provider access can serve a closed selection without authorizing any other generative service. */
export function assertModelInvocationAllowed(operation = 'provider_generation'): void {
  if (closedModelSelection.getStore()) return;
  assertGenerationAllowed(operation);
}
