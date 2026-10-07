import { describe, expect, it } from 'bun:test';
import type { ProviderContext } from '@/server/lilka/messages/domain/action-surface/action-provider';
import { createActionSurfaceExtensionProvider, createActionSurfaceRuntime } from '@/server/lilka/messages/domain/action-surface/action-provider-registry';
import type { ActionSurfaceSandboxHandlerModule } from '@/server/lilka/messages/domain/action-surface/action-surface-sandbox.types';
import { createToolInvokeProxy } from '@/server/lilka/messages/domain/action-surface/action-surface-tool-invoke.proxy';
import { SandboxActionSurfaceProvider } from '@/server/lilka/messages/domain/action-surface/sandbox-action-surface.provider';
import type { DeclarativeManifest } from '@/server/lilka/plugins/domain/action-surface/declarative-action-surface-manifest.schema';
import type { ActionCandidate } from '@/server/shared/types/action-surface';

const readPolicy = {
  risk: 'low' as const,
  requiresApproval: false,
  reversible: true,
  allowed: true,
};

const sandboxManifest: DeclarativeManifest = {
  id: 'inline-sandbox',
  displayName: 'Inline Sandbox',
  description: 'Script-backed surface',
  runtime: 'sandbox',
  sandboxEntry: 'handler.ts',
  requires: { tools: ['execute_tool'] },
  states: [],
};

const sampleAction = (id: string): ActionCandidate => ({
  id,
  providerId: 'extension:inline-sandbox',
  label: 'Probe',
  description: 'Probe',
  fixedArgs: {},
  generatedFields: {},
  policy: readPolicy,
});

const context = (): ProviderContext => ({
  tools: {
    execute_tool: {
      description: 'Execute named integration tool',
      inputSchema: { type: 'object' },
      execute: async (args) => ({ ok: true, args }),
    },
  },
  objective: 'probe sandbox',
  system: 'system1',
  maxActions: 8,
});

describe('SandboxActionSurfaceProvider', () => {
  it('routes lifecycle methods through an injected handler with allowlisted tool invoke', async () => {
    const invoked: string[] = [];
    const handler: ActionSurfaceSandboxHandlerModule = {
      observe: async (ctx) => {
        expect(ctx.providerId).toBe('extension:inline-sandbox');
        return { summary: `objective:${ctx.objective}` };
      },
      discover: async (ctx) => {
        await ctx.tools.invoke('execute_tool', { name: 'ping' });
        invoked.push('discover');
        return [sampleAction('extension:inline-sandbox:probe')];
      },
      execute: async (_ctx, action, args) => ({ actionId: action.id, args }),
      acceptResult: async () => {
        invoked.push('acceptResult');
      },
    };
    const provider = new SandboxActionSurfaceProvider({ manifest: sandboxManifest }, handler);
    expect(await provider.observe(context())).toEqual({
      providerId: 'extension:inline-sandbox',
      summary: 'objective:probe sandbox',
    });
    const actions = await provider.discover(context());
    expect(actions).toHaveLength(1);
    expect(invoked).toEqual(['discover']);
    expect(await provider.execute(actions[0]!, { q: 1 }, context())).toEqual({
      actionId: 'extension:inline-sandbox:probe',
      args: { q: 1 },
    });
    provider.acceptResult(actions[0]!, {}, { ok: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(invoked).toEqual(['discover', 'acceptResult']);
  });

  it('blocks tool invoke outside the manifest allowlist', async () => {
    const proxy = createToolInvokeProxy(context().tools, ['execute_tool']);
    await expect(proxy.invoke('other_tool', {})).rejects.toThrow(/allowlisted/);
  });

  it('composes sandbox providers through createActionSurfaceRuntime', async () => {
    const handler: ActionSurfaceSandboxHandlerModule = {
      observe: async () => ({ summary: 'sandbox runtime' }),
      discover: async () => [sampleAction('extension:inline-sandbox:runtime')],
      execute: async () => ({ ok: true }),
    };
    const binding = { manifest: sandboxManifest };
    expect(createActionSurfaceExtensionProvider(binding).id).toBe('extension:inline-sandbox');
    const runtime = createActionSurfaceRuntime({
      system: 'system1',
      config: { enabledProviders: ['extension:inline-sandbox'], maxActions: 8, maxSteps: 4, providerTimeoutMs: 5000 },
      providers: [new SandboxActionSurfaceProvider(binding, handler)],
      resolveTools: async () => context().tools,
      userMessages: ['sandbox'],
    });
    const surface = await runtime.discover();
    expect(surface.actions.some((action) => action.providerId === 'extension:inline-sandbox')).toBe(true);
  });
});
