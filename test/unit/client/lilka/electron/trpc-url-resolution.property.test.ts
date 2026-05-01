import { describe, expect, it, mock } from 'bun:test';
import fc from 'fast-check';

/**
 * Property 2: Resolução de URL tRPC respeita configuração
 *
 * **Validates: Requirements 4.1, 4.2**
 *
 * For any valid URL provided via `VITE_TRPC_URL`, `config.trpcUrl` SHALL
 * equal that URL. When the variable is not set, SHALL use the fallback
 * `http://localhost:3000/trpc`.
 */

const DEFAULT_TRPC_URL = 'http://localhost:3000/trpc';
const CONFIG_MODULE = '@/client/lilka/config';
const ENV_MODULE = '@/client/lilka/lib/env';

/**
 * Helper: mock the env module, bust the config cache, and re-require config.
 * This ensures each property iteration evaluates config.ts with fresh env values.
 */
function loadConfigWithEnv(trpcUrl: string | undefined) {
  mock.module(ENV_MODULE, () => ({
    env: { VITE_TRPC_URL: trpcUrl },
  }));

  // Clear the config module from require cache so it re-evaluates
  // with the newly mocked env values
  delete require.cache[require.resolve(CONFIG_MODULE)];

  return require(CONFIG_MODULE) as { config: { trpcUrl: string } };
}

/**
 * Arbitrary that generates valid URLs that pass Zod's `.url()` validation.
 * Combines protocol, authority, and path into well-formed URLs.
 */
const validUrlArb = fc
  .tuple(fc.constantFrom('http', 'https'), fc.webAuthority(), fc.webPath())
  .map(([protocol, authority, path]) => `${protocol}://${authority}${path}`);

describe('Property 2: Resolução de URL tRPC respeita configuração', () => {
  it('config.trpcUrl equals VITE_TRPC_URL when set to any valid URL', () => {
    fc.assert(
      fc.property(validUrlArb, (url) => {
        const { config } = loadConfigWithEnv(url);
        expect(config.trpcUrl).toBe(url);
      }),
      { numRuns: 100 },
    );
  });

  it('config.trpcUrl equals default fallback when VITE_TRPC_URL is unset', () => {
    fc.assert(
      fc.property(fc.constant(undefined), (_) => {
        const { config } = loadConfigWithEnv(undefined);
        expect(config.trpcUrl).toBe(DEFAULT_TRPC_URL);
      }),
      { numRuns: 100 },
    );
  });
});
