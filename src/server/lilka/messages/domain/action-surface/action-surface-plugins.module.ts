import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PluginEntity } from '@/server/lilka/plugins/domain/entities/plugin.entity';
import { PluginAgentBindingEntity } from '@/server/lilka/plugins/domain/entities/plugin-agent-binding.entity';
import { PluginComponentEntity } from '@/server/lilka/plugins/domain/entities/plugin-component.entity';
import { PluginVersionEntity } from '@/server/lilka/plugins/domain/entities/plugin-version.entity';
import { ActionSurfaceNativePluginsBootstrap } from './action-surface-native-plugins.bootstrap';
import { ActionSurfacePluginRegistryService } from './action-surface-plugin-registry.service';
import { ResolveAgentActionSurfaceExtensionsService } from './resolve-agent-action-surface-extensions.service';

@Module({
  imports: [TypeOrmModule.forFeature([PluginAgentBindingEntity, PluginComponentEntity, PluginEntity, PluginVersionEntity])],
  providers: [ActionSurfacePluginRegistryService, ActionSurfaceNativePluginsBootstrap, ResolveAgentActionSurfaceExtensionsService],
  exports: [ActionSurfacePluginRegistryService, ResolveAgentActionSurfaceExtensionsService],
})
export class ActionSurfacePluginsModule {}
