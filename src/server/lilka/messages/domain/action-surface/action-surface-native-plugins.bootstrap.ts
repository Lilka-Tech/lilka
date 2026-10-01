import { Injectable, type OnModuleInit } from '@nestjs/common';
import { bindGlobalActionSurfacePluginRegistry } from './action-surface-plugin-registry.global';
import { ActionSurfacePluginRegistryService } from './action-surface-plugin-registry.service';
import { registerNativePlugins } from './register-native-action-surface-plugins';

@Injectable()
export class ActionSurfaceNativePluginsBootstrap implements OnModuleInit {
  constructor(private readonly registry: ActionSurfacePluginRegistryService) {}

  onModuleInit(): void {
    registerNativePlugins(this.registry);
    bindGlobalActionSurfacePluginRegistry(this.registry);
  }
}
