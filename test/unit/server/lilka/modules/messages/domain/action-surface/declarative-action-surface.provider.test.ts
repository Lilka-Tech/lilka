import { describe, expect, it } from 'bun:test';
import type { ProviderContext } from '@/server/lilka/messages/domain/action-surface/action-provider';
import { createActionSurfaceRuntime } from '@/server/lilka/messages/domain/action-surface/action-provider-registry';
import { DeclarativeActionSurfaceProvider } from '@/server/lilka/messages/domain/action-surface/declarative-action-surface.provider';
import type { DeclarativeManifest } from '@/server/lilka/plugins/domain/action-surface/declarative-action-surface-manifest.schema';

export const datadogLogsFixtureManifest: DeclarativeManifest = {
  id: 'datadog-logs',
  displayName: 'Datadog Logs',
  description: 'Browse services and drill into log queries',
  requires: { tools: ['execute_tool'] },
  initialState: 'services',
  states: [
    {
      id: 'services',
      observe: 'Available Datadog services',
      discover: [
        {
          id: 'list-services',
          label: 'List services',
          description: 'Fetch service catalog',
          toolName: 'execute_tool',
          fixedArgs: { name: 'datadog_list_services', args: {} },
          expandResult: {
            path: 'services',
            labelField: 'name',
            descriptionField: 'env',
            navigateTo: 'service-detail',
            bindArgs: { service: 'name' },
          },
        },
      ],
    },
    {
      id: 'service-detail',
      observe: 'Selected service logs',
      discover: [
        {
          id: 'query-logs',
          label: 'Query logs',
          toolName: 'execute_tool',
          fixedArgs: { name: 'datadog_query_logs' },
          generatedFields: {
            args: {
              type: 'object',
              properties: {
                service: { type: 'string' },
                query: { type: 'string' },
              },
              required: ['service', 'query'],
            },
          },
        },
        {
          id: 'back',
          label: 'Back to services',
          navigateTo: 'services',
          fixedArgs: {},
        },
      ],
    },
  ],
};

const context = (objective = 'show datadog logs'): ProviderContext => ({
  tools: {
    execute_tool: {
      description: 'Execute named integration tool',
      inputSchema: { type: 'object' },
      execute: async () => ({
        services: [
          { name: 'checkout-api', env: 'prod' },
          { name: 'billing-api', env: 'prod' },
        ],
      }),
    },
  },
  objective,
  system: 'system1',
  maxActions: 24,
});

describe('DeclarativeActionSurfaceProvider', () => {
  it('materializes discover actions from the manifest state', async () => {
    const provider = new DeclarativeActionSurfaceProvider(datadogLogsFixtureManifest);
    const actions = await provider.discover(context());
    expect(actions.map((action) => action.label)).toEqual(['List services']);
    expect(actions[0]?.id).toBe('extension:datadog-logs:services:list-services');
    expect(actions[0]?.toolName).toBe('execute_tool');
  });

  it('expands list results into drill-down actions', async () => {
    const provider = new DeclarativeActionSurfaceProvider(datadogLogsFixtureManifest);
    const list = (await provider.discover(context())).find((action) => action.id.endsWith(':list-services'))!;
    provider.acceptResult(list, list.fixedArgs, {
      services: [
        { name: 'checkout-api', env: 'prod' },
        { name: 'billing-api', env: 'prod' },
      ],
    });
    const drilled = await provider.discover(context());
    expect(drilled.some((action) => action.label === 'checkout-api')).toBe(true);
    expect((await provider.observe()).summary).toContain('Available Datadog services');
  });

  it('composes through createActionSurfaceRuntime with extensionManifests', async () => {
    const runtime = createActionSurfaceRuntime({
      system: 'system1',
      config: { enabledProviders: ['tools'], maxActions: 24, maxSteps: 8, providerTimeoutMs: 5000 },
      extensionManifests: [datadogLogsFixtureManifest],
      resolveTools: async () => context().tools,
      userMessages: ['datadog'],
      providers: [],
    });
    const surface = await runtime.discover();
    expect(surface.actions.some((action) => action.providerId === 'extension:datadog-logs')).toBe(true);
  });
});
