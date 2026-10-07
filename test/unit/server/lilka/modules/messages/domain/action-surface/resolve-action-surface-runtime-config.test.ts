import { expect, test } from 'bun:test';
import {
  maxActionsForContextWindow,
  resolveActionSurfaceRuntimeConfig,
  resolveEnabledActionSurfaceProviders,
} from '@/server/lilka/messages/domain/action-surface/resolve-action-surface-runtime-config';

test('maxActionsForContextWindow scales with model window and caps at 255', () => {
  expect(maxActionsForContextWindow(12_000)).toBe(80);
  expect(maxActionsForContextWindow(1_000_000)).toBe(255);
  expect(maxActionsForContextWindow(null)).toBeGreaterThanOrEqual(4);
});

test('resolveEnabledActionSurfaceProviders follows granted tools', () => {
  const enabled = resolveEnabledActionSurfaceProviders({
    workspaceRoot: '/tmp/project',
    tools: {
      file_read: { inputSchema: {} },
      search_tools: { inputSchema: {} },
    },
  });
  expect(enabled).toContain('filesystem');
  expect(enabled).toContain('tools');
  expect(enabled).not.toContain('mcp');
});

test('resolveActionSurfaceRuntimeConfig keeps only persisted timeout', () => {
  const config = resolveActionSurfaceRuntimeConfig({
    persisted: { providerTimeoutMs: 5000, maxSteps: 99, enabledProviders: ['tools'] },
    contextWindow: 32_000,
    tools: { status: { inputSchema: {} }, search_tools: { inputSchema: {} } },
  });
  expect(config.providerTimeoutMs).toBe(5000);
  expect(config.maxActions).toBe(Math.floor(32_000 / 150));
  expect(config.enabledProviders).toContain('tools');
});
