import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HookReactionDispatcher, HookReactionWorker, ReactionExecutor, ReactionPublisher } from './application/reactions';
import { HookReactionDispatchEntity } from './domain/entities/hook-reaction-dispatch.entity';
import { TypeOrmReactionRepository } from './outbound/repositories/typeorm-reaction.repository';

@Module({
  imports: [TypeOrmModule.forFeature([HookReactionDispatchEntity])],
  providers: [
    TypeOrmReactionRepository,
    HookReactionWorker,
    { provide: HookReactionDispatcher, useFactory: (repository: TypeOrmReactionRepository, publisher: ReactionPublisher, executor: ReactionExecutor) => new HookReactionDispatcher(repository, publisher, executor), inject: [TypeOrmReactionRepository, ReactionPublisher, ReactionExecutor] },
  ],
  exports: [TypeOrmReactionRepository, HookReactionWorker],
})
export class HooksModule {}
