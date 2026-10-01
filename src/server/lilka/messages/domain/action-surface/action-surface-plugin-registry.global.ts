import { ActionSurfacePluginRegistryService } from './action-surface-plugin-registry.service';
import { registerNativePlugins } from './register-native-action-surface-plugins';

let globalPluginRegistry: ActionSurfacePluginRegistryService | undefined;

export function bindGlobalActionSurfacePluginRegistry(registry: ActionSurfacePluginRegistryService): void {
  globalPluginRegistry = registry;
}

export function getGlobalActionSurfacePluginRegistry(): ActionSurfacePluginRegistryService {
  if (!globalPluginRegistry) {
    const registry = new ActionSurfacePluginRegistryService();
    registerNativePlugins(registry);
    globalPluginRegistry = registry;
  }
  return globalPluginRegistry;
}
