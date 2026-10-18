import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AgentEntity } from '../agents/domain/entities/agent.entity';
import { ExecutionTraceEntity } from '../execution-traces/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '../execution-traces/domain/entities/trace-event.entity';
import { MemoriesModule } from '../memories/memories.module';
import { ProjectEntity } from '../projects/domain/entities/project.entity';
import { SecretsModule } from '../secrets/secrets.module';
import { SkillFileSyncService } from '../skills/domain/services/skill-file-sync.service';
import { SkillScriptService } from '../skills/domain/services/skill-script.service';
import { SkillsModule } from '../skills/skills.module';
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
import { HookMigrationDiagnosticEntity } from './domain/entities/hook-migration-diagnostic.entity';
import { HookReactionDispatchEntity } from './domain/entities/hook-reaction-dispatch.entity';
import { IdleSkillReviewService } from './domain/services/idle-skill-review.service';
import { ProjectHookDefaultsService } from './domain/services/project-hook-defaults.service';
import { HookConfigurationService } from './inbound/hook-configuration.service';
import { HookConfigurationRouter } from './inbound/routers/hook-configuration.router';
import { RegisteredSkillScriptCatalog } from './outbound/actions/registered-skill-script.catalog';
import { DeterministicHooksMigrationSeed } from './outbound/migration/deterministic-hooks-migration.seed';
import { HookDefinitionDecisionPreludeSeed } from './outbound/migration/hook-definition-decision-prelude.seed';
import { HookReactionSnapshotMigrationSeed } from './outbound/migration/hook-reaction-snapshot-migration.seed';
import { TypeOrmReactionRepository } from './outbound/repositories/typeorm-reaction.repository';

@Module({
  imports: [
    SkillsModule,
    MemoriesModule,
    SecretsModule,
    TypeOrmModule.forFeature([
      HookDefinitionEntity,
      HookReactionDispatchEntity,
      HookActionEntity,
      HookMigrationDiagnosticEntity,
      AgentEntity,
      ProjectEntity,
      ExecutionTraceEntity,
      TraceEventEntity,
    ]),
  ],
  providers: [
    HookReactionSnapshotMigrationSeed,
    DeterministicHooksMigrationSeed,
    HookDefinitionDecisionPreludeSeed,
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
    ProjectHookDefaultsService,
    IdleSkillReviewService,
    {
      provide: HookReactionDispatcher,
      useFactory: (repository: TypeOrmReactionRepository, publisher: ReactionPublisher, executor: ReactionExecutor) =>
        new HookReactionDispatcher(repository, publisher, executor),
      inject: [TypeOrmReactionRepository, ReactionPublisher, ReactionExecutor],
    },
  ],
  exports: [
    HookConfigurationService,
    TypeOrmReactionRepository,
    HookReactionDispatcher,
    HookReactionWorker,
    ReactionActionHandlerRegistry,
    RegisteredSkillScriptCatalog,
    ProjectHookDefaultsService,
    IdleSkillReviewService,
  ],
})
export class HooksModule {}
