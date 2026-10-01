import { expect, it } from 'bun:test';
import { ActionSurfacePluginRegistryService } from '@/server/lilka/messages/domain/action-surface/action-surface-plugin-registry.service';
import { registerNativePlugins } from '@/server/lilka/messages/domain/action-surface/register-native-action-surface-plugins';

it('registers orchestration in the native plugin catalog without exposing factories', () => {
  const registry = new ActionSurfacePluginRegistryService();
  registerNativePlugins(registry);
  const catalog = registry.listCatalog();
  expect(catalog.map((item) => item.id)).toContain('orchestration');
  expect(catalog.find((item) => item.id === 'orchestration')).toMatchObject({
    displayName: 'Orchestration',
    kind: 'native',
    defaultEnabled: false,
  });
  expect('factory' in (catalog[0] as object)).toBe(false);
});

it('does not instantiate orchestration without a session', () => {
  const registry = new ActionSurfacePluginRegistryService();
  registerNativePlugins(registry);
  const orchestration = registry.list().find((plugin) => plugin.id === 'orchestration');
  expect(orchestration?.factory({ resolveTools: async () => ({}), userMessages: [], system: 'system1' })).toBeUndefined();
});

it('instantiates orchestration from ActionSurfaceCompositionOptions.orchestrationSession', () => {
  const registry = new ActionSurfacePluginRegistryService();
  registerNativePlugins(registry);
  const orchestration = registry.list().find((plugin) => plugin.id === 'orchestration');
  const provider = orchestration?.factory({
    resolveTools: async () => ({}),
    userMessages: [],
    system: 'system2',
    orchestrationSession: {
      terminalStep: true,
      postTaskComment: async () => ({ success: true }),
      listTaskComments: async () => ({ comments: [], nextCursor: null }),
    },
  });
  expect(provider?.id).toBe('orchestration');
});
