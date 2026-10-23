import { expect, test } from 'bun:test';
import { routerStreamIdleTimeout } from '@/server/lilka/messages/domain/services/stream-idle-timeout';
import type { CustomModelRouterConfig } from '@/server/shared/types/custom-model-router';

test('only buffered router rounds extend idle timeout to their complete configured deadline with margin', () => {
  const config = { timeoutMs: 100000, decisionTimeoutMs: 60000, mode: 'select' } as CustomModelRouterConfig;
  expect(routerStreamIdleTimeout(120000)).toBe(120000);
  expect(routerStreamIdleTimeout(120000, config)).toBe(165000);
  expect(routerStreamIdleTimeout(120000, { ...config, mode: 'synthesize' })).toBe(265000);
  expect(routerStreamIdleTimeout(120000, { ...config, mode: 'auto' })).toBe(265000);
  expect(routerStreamIdleTimeout(300000, config)).toBe(300000);
});
