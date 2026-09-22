import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HookReactionDispatcher, HookReactionWorker, ReactionActionHandlerRegistry, ReactionExecutor, ReactionPublisher, TypeOrmReactionExecutor, WorkerReactionPublisher } from './application/reactions';
import { HookActionEntity } from './domain/entities/hook-action.entity';
import { HookReactionDispatchEntity } from './domain/entities/hook-reaction-dispatch.entity';
import { HookDefinitionEntity } from './domain/entities/hook-definition.entity';
import { AgentEntity } from '../agents/domain/entities/agent.entity';
import { ProjectEntity } from '../projects/domain/entities/project.entity';
import { ExecutionTraceEntity } from '../execution-traces/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '../execution-traces/domain/entities/trace-event.entity';
import { HookConfigurationService } from './inbound/hook-configuration.service';
import { HookConfigurationRouter } from './inbound/routers/hook-configuration.router';
import { TypeOrmReactionRepository } from './outbound/repositories/typeorm-reaction.repository';

@Module({
  imports: [TypeOrmModule.forFeature([HookDefinitionEntity, HookReactionDispatchEntity, HookActionEntity, AgentEntity, ProjectEntity, ExecutionTraceEntity, TraceEventEntity])],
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
    { provide: HookReactionDispatcher, useFactory: (repository: TypeOrmReactionRepository, publisher: ReactionPublisher, executor: ReactionExecutor) => new HookReactionDispatcher(repository, publisher, executor), inject: [TypeOrmReactionRepository, ReactionPublisher, ReactionExecutor] },
  ],
  exports: [TypeOrmReactionRepository, HookReactionWorker, ReactionActionHandlerRegistry],
})
export class HooksModule {}
