import type { McpExpansionBinding } from '@/server/lilka/mcps/domain/schemas/mcp-action-surface-expansion.schema';
import type { ActionSurfaceExtensionBinding } from '@/server/lilka/plugins/domain/action-surface/action-surface-extension.types';
import type { DeclarativeManifest } from '@/server/lilka/plugins/domain/action-surface/declarative-action-surface-manifest.schema';
import { extensionProviderId } from '@/server/lilka/plugins/domain/action-surface/declarative-action-surface-manifest.schema';
import type { AcpOrchestrationSession } from '../../outbound/adapters/acp-orchestration.types';
import type { ActionProvider } from './action-provider';
import { DeclarativeActionSurfaceProvider } from './declarative-action-surface.provider';
import { SandboxActionSurfaceProvider } from './sandbox-action-surface.provider';
import { McpExpansionActionProvider } from './mcp-expansion-action-provider';
import { mcpExpansionProviderId } from './mcp-expansion-materialize';
import { ActionSurfaceRuntime, type ActionSurfaceRuntimeOptions } from './action-surface-runtime';
import type { ActionProviderFactory } from './action-surface-plugin.types';

export type ActionSurfaceCompositionOptions = Omit<ActionSurfaceRuntimeOptions, 'providers'> & {
  providers?: ActionProvider[];
  orchestrationSession?: AcpOrchestrationSession;
  extensionManifests?: DeclarativeManifest[];
  extensionBindings?: ActionSurfaceExtensionBinding[];
  mcpExpansionBindings?: McpExpansionBinding[];
};
export type { ActionProviderFactory };

/** Explicit composition registry. The decision runtime knows only ActionProvider. */
export class ActionProviderRegistry {
  private readonly factories = new Map<string, ActionProviderFactory>();
  register(id: string, factory: ActionProviderFactory): this {
    if (this.factories.has(id)) throw new Error(`Action provider already registered: ${id}`);
    this.factories.set(id, factory);
    return this;
  }
  create(options: ActionSurfaceCompositionOptions): ActionProvider[] {
    return [...this.factories.values()].flatMap((factory) => {
      const provider = factory(options);
      return provider ? [provider] : [];
    });
  }
}

export function builtinActionProviderRegistry(): ActionProviderRegistry {
  const { getGlobalActionSurfacePluginRegistry } = require('./action-surface-plugin-registry.global') as typeof import('./action-surface-plugin-registry.global');
  return getGlobalActionSurfacePluginRegistry().createRegistry();
}

export function createActionSurfaceExtensionProvider(binding: ActionSurfaceExtensionBinding): ActionProvider {
  const runtime = binding.manifest.runtime ?? 'declarative';
  if (runtime === 'sandbox') return new SandboxActionSurfaceProvider(binding);
  return new DeclarativeActionSurfaceProvider(binding.manifest);
}

function normalizeExtensionBindings(options: ActionSurfaceCompositionOptions): ActionSurfaceExtensionBinding[] {
  const bindings = [...(options.extensionBindings ?? [])];
  for (const manifest of options.extensionManifests ?? []) bindings.push({ manifest });
  return bindings;
}

function extensionProviders(bindings: ActionSurfaceExtensionBinding[] | undefined): ActionProvider[] {
  return (bindings ?? []).map((binding) => createActionSurfaceExtensionProvider(binding));
}

export function mergeEnabledExtensionProviders(
  config: ActionSurfaceRuntimeOptions['config'],
  bindings: ActionSurfaceExtensionBinding[] | undefined,
): ActionSurfaceRuntimeOptions['config'] {
  if (!bindings?.length) return config;
  const enabled = new Set(config?.enabledProviders ?? []);
  for (const binding of bindings) enabled.add(extensionProviderId(binding.manifest.id));
  return { ...config, enabledProviders: [...enabled] };
}

function mcpExpansionProviders(bindings: McpExpansionBinding[] | undefined): ActionProvider[] {
  return (bindings ?? []).map((binding) => new McpExpansionActionProvider(binding));
}

export function mergeEnabledMcpExpansionProviders(
  config: ActionSurfaceRuntimeOptions['config'],
  bindings: McpExpansionBinding[] | undefined,
): ActionSurfaceRuntimeOptions['config'] {
  if (!bindings?.length) return config;
  const enabled = new Set(config?.enabledProviders ?? []);
  if (!enabled.has('mcp')) return config;
  for (const binding of bindings) enabled.add(mcpExpansionProviderId(binding.mcpId, binding.expansion.expansionId));
  return { ...config, enabledProviders: [...enabled] };
}

/** Registers additive MCP expansion providers on a composition registry at runtime. */
export function registerMcpExpansionActionSurfacePlugins(registry: ActionProviderRegistry, bindings: McpExpansionBinding[]): void {
  for (const binding of bindings) {
    const id = mcpExpansionProviderId(binding.mcpId, binding.expansion.expansionId);
    registry.register(id, () => new McpExpansionActionProvider(binding));
  }
}

export function createActionSurfaceRuntime(
  options: ActionSurfaceCompositionOptions,
  registry = builtinActionProviderRegistry(),
): ActionSurfaceRuntime {
  const extensionBindings = normalizeExtensionBindings(options);
  const providers = [
    ...(options.providers ?? registry.create(options)),
    ...extensionProviders(extensionBindings),
    ...mcpExpansionProviders(options.mcpExpansionBindings),
  ];
  let config = mergeEnabledExtensionProviders(options.config, extensionBindings);
  config = mergeEnabledMcpExpansionProviders(config, options.mcpExpansionBindings);
  return new ActionSurfaceRuntime({ ...options, config, providers });
}
