import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HookReactionDispatcher, HookReactionWorker, ReactionActionHandlerRegistry, ReactionExecutor, ReactionPublisher, TypeOrmReactionExecutor, WorkerReactionPublisher } from './application/reactions';
import { HookActionEntity } from './domain/entities/hook-action.entity';
import { HookReactionDispatchEntity } from './domain/entities/hook-reaction-dispatch.entity';
import { TypeOrmReactionRepository } from './outbound/repositories/typeorm-reaction.repository';

@Module({
  imports: [TypeOrmModule.forFeature([HookReactionDispatchEntity, HookActionEntity])],
  providers: [
    TypeOrmReactionRepository,
    ReactionActionHandlerRegistry,
    TypeOrmReactionExecutor,
    WorkerReactionPublisher,
    { provide: ReactionPublisher, useExisting: WorkerReactionPublisher },
    { provide: ReactionExecutor, useExisting: TypeOrmReactionExecutor },
    HookReactionWorker,
    { provide: HookReactionDispatcher, useFactory: (repository: TypeOrmReactionRepository, publisher: ReactionPublisher, executor: ReactionExecutor) => new HookReactionDispatcher(repository, publisher, executor), inject: [TypeOrmReactionRepository, ReactionPublisher, ReactionExecutor] },
  ],
  exports: [TypeOrmReactionRepository, HookReactionWorker, ReactionActionHandlerRegistry],
})
export class HooksModule {}
