import { Module } from '@nestjs/common';
import { ConversationsModule } from '@/server/lilka/conversations/conversations.module';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { TriggersModule } from '@/server/lilka/triggers/triggers.module';
import { GoalContextService } from './domain/services/goal-context.service';
import { GoalContinuationService } from './domain/services/goal-continuation.service';
import { ClearGoalUseCase } from './domain/use-cases/clear-goal.use-case';
import { ListGoalsUseCase } from './domain/use-cases/list-goals.use-case';
import { QueryGoalUseCase } from './domain/use-cases/query-goal.use-case';
import { UpdateGoalStatusUseCase } from './domain/use-cases/update-goal-status.use-case';
import { GoalRouter } from './inbound/routers/goal.router';

@Module({
  imports: [MessagesModule, ConversationsModule, ProjectsModule, TriggersModule],
  providers: [GoalContextService, GoalContinuationService, QueryGoalUseCase, UpdateGoalStatusUseCase, ClearGoalUseCase, ListGoalsUseCase, GoalRouter],
  exports: [QueryGoalUseCase, UpdateGoalStatusUseCase],
})
export class GoalsModule {}
