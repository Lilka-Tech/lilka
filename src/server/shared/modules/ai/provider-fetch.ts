import { fetch as undiciFetch } from 'undici';
import { assertModelInvocationAllowed } from './closed-model-selection';
import { assertConfiguredInvocation } from './cognitive-execution-policy';

/**
 * Keep remote provider streams outside Bun's native fetch implementation.
 *
 * A provider closing or failing an SSE response has triggered a native Bun
 * allocator panic in the desktop runtime. Native panics bypass every
 * JavaScript error boundary, leaving the generation marked as running and
 * preventing provider fallback. Undici turns the same transport failures into
 * ordinary rejected promises that the generation pipeline can recover from.
 */
export const providerFetch = ((input: Parameters<typeof globalThis.fetch>[0], init?: Parameters<typeof globalThis.fetch>[1]) => {
  assertModelInvocationAllowed('provider_request');
  assertConfiguredInvocation();
  return undiciFetch(input as Parameters<typeof undiciFetch>[0], init as Parameters<typeof undiciFetch>[1]);
}) as unknown as typeof globalThis.fetch;
