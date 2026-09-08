import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NativePluginService } from '@/server/lilka/plugins/application/services/native-plugin.service';
import { AgentsModule } from '../agents/agents.module';
import { CommandsModule } from '../commands/commands.module';
import { McpsModule } from '../mcps/mcps.module';
import { SkillsModule } from '../skills/skills.module';
import { ToolCallPermissionEntity } from '../tool-call-permissions/domain/entities/tool-call-permission.entity';
import { TriggersModule } from '../triggers/triggers.module';
import { PluginEntity } from './domain/entities/plugin.entity';
import { PluginAgentBindingEntity } from './domain/entities/plugin-agent-binding.entity';
import { PluginComponentEntity } from './domain/entities/plugin-component.entity';
import { PluginRequirementEntity } from './domain/entities/plugin-requirement.entity';
import { PluginSecretEntity } from './domain/entities/plugin-secret.entity';
import { PluginVersionEntity } from './domain/entities/plugin-version.entity';
import { ExternalPluginSourceService } from './domain/services/external-plugin-source.service';
import { GitPluginImportService } from './domain/services/git-plugin-import.service';
import { NativePluginHookMapperService } from './domain/services/native-plugin-hook-mapper.service';
import { NativePluginInspectorService } from './domain/services/native-plugin-inspector.service';
import { PluginFormatDetectorService } from './domain/services/plugin-format-detector.service';
import { PluginRouter } from './inbound/plugin.router';
import { NativePluginStorageService } from './outbound/native-plugin-storage.service';
import { PluginSchemaMigrationSeed } from './outbound/plugin-schema-migration.seed';

@Module({
  imports: [
    SkillsModule,
    McpsModule,
    forwardRef(() => AgentsModule),
    CommandsModule,
    TriggersModule,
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
  providers: [
    PluginRouter,
    NativePluginService,
    NativePluginInspectorService,
    NativePluginHookMapperService,
    NativePluginStorageService,
    ExternalPluginSourceService,
    PluginFormatDetectorService,
    GitPluginImportService,
    PluginSchemaMigrationSeed,
  ],
  exports: [NativePluginService, GitPluginImportService, ExternalPluginSourceService],
})
export class PluginsModule {}
