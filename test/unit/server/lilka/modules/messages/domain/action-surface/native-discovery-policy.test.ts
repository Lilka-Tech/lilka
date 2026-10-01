import { expect, test } from 'bun:test';
import { createActionSurfaceRuntime } from '@/server/lilka/messages/domain/action-surface/action-provider-registry';
import type { DomainToolSet } from '@/server/shared/types/message-generation.type';

for (const [provider, executor] of [
  ['tools', 'search_tools'],
  ['mcp', 'find_mcp'],
  ['skills', 'search_skills'],
] as const) {
  for (const actionPolicy of [{ allowed: false }, { requiresApproval: true }]) {
    test(`${provider} excludes discovery forbidden by its underlying tool policy`, async () => {
      const tools: DomainToolSet = { [executor]: { description: 'search', inputSchema: {}, execute: async () => [], actionPolicy } };
      const runtime = createActionSurfaceRuntime({
        resolveTools: async () => tools,
        userMessages: ['search'],
        system: 'system2',
        config: { enabledProviders: [provider] },
      });
      expect((await runtime.discover()).actions).toHaveLength(0);
    });
  }
  test(`${provider} rechecks a revoked discovery policy before executing`, async () => {
    let called = false;
    const tools: DomainToolSet = {
      [executor]: {
        description: 'search',
        inputSchema: {},
        execute: async () => {
          called = true;
          return [];
        },
      },
    };
    const runtime = createActionSurfaceRuntime({
      resolveTools: async () => tools,
      userMessages: ['search'],
      system: 'system2',
      config: { enabledProviders: [provider] },
    });
    const surface = await runtime.discover();
    tools[executor].actionPolicy = { requiresApproval: true };
    const result = await runtime.execute(surface.actions[0].id, {}, surface.version);
    expect(result.success).toBe(false);
    expect(result.error).toBe('ACTION_POLICY_CHANGED');
    expect(called).toBe(false);
  });
}
test('skills discovery respects the execute_tool fallback policy', async () => {
  const runtime = createActionSurfaceRuntime({
    resolveTools: async () => ({
      search_skills: { description: 'declaration without executor', inputSchema: {} },
      execute_tool: { description: 'executor', inputSchema: {}, execute: async () => [], actionPolicy: { allowed: false } },
    }),
    attachedSkills: [{ id: 'skill-1', name: 'skill', description: 'attached' }],
    userMessages: ['search'],
    system: 'system2',
    config: { enabledProviders: ['skills'] },
  });
  expect((await runtime.discover()).actions).toHaveLength(0);
});
