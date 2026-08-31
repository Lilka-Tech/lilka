import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { McpsModule } from '../mcps/mcps.module';
import { SkillsModule } from '../skills/skills.module';
import { ToolCallPermissionEntity } from '../tool-call-permissions/domain/entities/tool-call-permission.entity';
import { PluginEntity } from './domain/entities/plugin.entity';
import { PluginAgentBindingEntity } from './domain/entities/plugin-agent-binding.entity';
import { PluginComponentEntity } from './domain/entities/plugin-component.entity';
import { PluginRequirementEntity } from './domain/entities/plugin-requirement.entity';
import { PluginSecretEntity } from './domain/entities/plugin-secret.entity';
import { PluginVersionEntity } from './domain/entities/plugin-version.entity';
import { NativePluginService } from './domain/services/native-plugin.service';
import { NativePluginInspectorService } from './domain/services/native-plugin-inspector.service';
import { PluginRouter } from './inbound/plugin.router';
import { NativePluginStorageService } from './outbound/native-plugin-storage.service';
import { PluginSchemaMigrationSeed } from './outbound/plugin-schema-migration.seed';

@Module({
  imports: [
    SkillsModule,
    McpsModule,
    TypeOrmModule.forFeature([
      PluginEntity,
      PluginVersionEntity,
      PluginComponentEntity,
      PluginAgentBindingEntity,
      PluginSecretEntity,
      PluginRequirementEntity,
      ToolCallPermissionEntity,
    ]),
  ],
  providers: [PluginRouter, NativePluginService, NativePluginInspectorService, NativePluginStorageService, PluginSchemaMigrationSeed],
  exports: [NativePluginService],
})
export class PluginsModule {}
