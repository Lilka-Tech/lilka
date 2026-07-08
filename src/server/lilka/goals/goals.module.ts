import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TasksModule } from '../tasks/tasks.module';
import { GoalEntity } from './domain/entities/goal.entity';
import { GoalRepository } from './domain/repositories/goal.repository';
import { GoalEventService } from './domain/services/goal-event.service';
import { GoalOutputEvaluator } from './domain/services/goal-output-evaluator.service';
import { GoalRunnerService } from './domain/services/goal-runner.service';
import { ChangeGoalStatusUseCase } from './domain/use-cases/change-goal-status.use-case';
import { CreateGoalUseCase } from './domain/use-cases/create-goal.use-case';
import { QueryGoalByIdUseCase } from './domain/use-cases/query-goal-by-id.use-case';
import { QueryGoalsUseCase } from './domain/use-cases/query-goals.use-case';
import { UpdateGoalUseCase } from './domain/use-cases/update-goal.use-case';
import { GoalRouter } from './inbound/routers/goal.router';
import { GoalRepositoryAdapter } from './outbound/adapters/goal.repository.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([GoalEntity]), TasksModule],
  providers: [
    GoalRouter,
    GoalEventService,
    GoalRunnerService,
    GoalOutputEvaluator,
    CreateGoalUseCase,
    QueryGoalsUseCase,
    QueryGoalByIdUseCase,
    UpdateGoalUseCase,
    ChangeGoalStatusUseCase,
    { provide: GoalRepository, useClass: GoalRepositoryAdapter },
  ],
  exports: [
    GoalRepository,
    GoalEventService,
    GoalRunnerService,
    CreateGoalUseCase,
    QueryGoalsUseCase,
    QueryGoalByIdUseCase,
    UpdateGoalUseCase,
    ChangeGoalStatusUseCase,
  ],
})
export class GoalsModule {}
