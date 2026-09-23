import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AgentEntity } from '../agents/domain/entities/agent.entity';
import { ExecutionTraceEntity } from '../execution-traces/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '../execution-traces/domain/entities/trace-event.entity';
import { ProjectEntity } from '../projects/domain/entities/project.entity';
import { SkillFileSyncService } from '../skills/domain/services/skill-file-sync.service';
import { SkillScriptService } from '../skills/domain/services/skill-script.service';
import { SkillsModule } from '../skills/skills.module';
import { BehaviorHookBindingEntity } from '../system-behaviors/domain/entities/behavior-hook-binding.entity';
import { SystemBehaviorSettingEntity } from '../system-behaviors/domain/entities/system-behavior-setting.entity';
import {
  HookReactionDispatcher,
  HookReactionWorker,
  ReactionActionHandlerRegistry,
  ReactionExecutor,
  ReactionPublisher,
  TypeOrmReactionExecutor,
  WorkerReactionPublisher,
} from './application/reactions';
import { HookActionEntity } from './domain/entities/hook-action.entity';
import { HookDefinitionEntity } from './domain/entities/hook-definition.entity';
import { HookReactionDispatchEntity } from './domain/entities/hook-reaction-dispatch.entity';
import { HookConfigurationService } from './inbound/hook-configuration.service';
import { HookConfigurationRouter } from './inbound/routers/hook-configuration.router';
import { RegisteredSkillScriptCatalog } from './outbound/actions/registered-skill-script.catalog';
import { HookMigrationDiagnosticEntity } from './outbound/migration/hook-migration-diagnostic.entity';
import { LegacyHookStateMigrationSeed } from './outbound/migration/legacy-hook-state-migration.seed';
import { TypeOrmReactionRepository } from './outbound/repositories/typeorm-reaction.repository';

@Module({
  imports: [
    SkillsModule,
    TypeOrmModule.forFeature([
      HookDefinitionEntity,
      HookReactionDispatchEntity,
      HookActionEntity,
      HookMigrationDiagnosticEntity,
      SystemBehaviorSettingEntity,
      BehaviorHookBindingEntity,
      AgentEntity,
      ProjectEntity,
      ExecutionTraceEntity,
      TraceEventEntity,
    ]),
  ],
  providers: [
    TypeOrmReactionRepository,
    ReactionActionHandlerRegistry,
    TypeOrmReactionExecutor,
    WorkerReactionPublisher,
    { provide: ReactionPublisher, useExisting: WorkerReactionPublisher },
    { provide: ReactionExecutor, useExisting: TypeOrmReactionExecutor },
    HookReactionWorker,
    HookConfigurationService,
    HookConfigurationRouter,
    {
      provide: RegisteredSkillScriptCatalog,
      useFactory: (db: DataSource, scripts: SkillScriptService, sync: SkillFileSyncService) => new RegisteredSkillScriptCatalog(db, scripts, sync),
      inject: [DataSource, SkillScriptService, SkillFileSyncService],
    },
    LegacyHookStateMigrationSeed,
    {
      provide: HookReactionDispatcher,
      useFactory: (repository: TypeOrmReactionRepository, publisher: ReactionPublisher, executor: ReactionExecutor) =>
        new HookReactionDispatcher(repository, publisher, executor),
      inject: [TypeOrmReactionRepository, ReactionPublisher, ReactionExecutor],
    },
  ],
  exports: [TypeOrmReactionRepository, HookReactionWorker, ReactionActionHandlerRegistry, RegisteredSkillScriptCatalog, LegacyHookStateMigrationSeed],
})
export class HooksModule {}
