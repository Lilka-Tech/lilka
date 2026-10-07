import { Injectable } from '@nestjs/common';
import type { ActionProvider } from './action-provider';
import type { ActionSurfaceCompositionOptions } from './action-provider-registry';
import { ActionProviderRegistry } from './action-provider-registry-core';
import type { ActionSurfacePluginDescriptor } from './action-surface-plugin.types';

@Injectable()
export class ActionSurfacePluginRegistryService {
  private readonly plugins = new Map<string, ActionSurfacePluginDescriptor>();

  register(descriptor: ActionSurfacePluginDescriptor): void {
    if (this.plugins.has(descriptor.id)) throw new Error(`Action surface plugin already registered: ${descriptor.id}`);
    this.plugins.set(descriptor.id, descriptor);
  }

  list(): ActionSurfacePluginDescriptor[] {
    return [...this.plugins.values()];
  }

  listCatalog(): Array<Pick<ActionSurfacePluginDescriptor, 'id' | 'displayName' | 'description' | 'kind' | 'defaultEnabled'>> {
    return this.list().map(({ id, displayName, description, kind, defaultEnabled }) => ({
      id,
      displayName,
      description,
      kind,
      defaultEnabled,
    }));
  }

  createRegistry(enabledIds?: string[]): ActionProviderRegistry {
    const registry = new ActionProviderRegistry();
    const enabled = enabledIds ? new Set(enabledIds) : undefined;
    for (const plugin of this.plugins.values()) {
      if (enabled && !enabled.has(plugin.id)) continue;
      registry.register(plugin.id, plugin.factory);
    }
    return registry;
  }

  createProviders(options: ActionSurfaceCompositionOptions, enabledIds?: string[]): ActionProvider[] {
    return this.createRegistry(enabledIds).create(options);
  }
}
