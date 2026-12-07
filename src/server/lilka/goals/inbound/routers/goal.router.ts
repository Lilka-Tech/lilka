import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { throwDomainError } from '@/server/shared/trpc/domain-error';
import { ClearGoalUseCase } from '../../domain/use-cases/clear-goal.use-case';
import { ListGoalsUseCase } from '../../domain/use-cases/list-goals.use-case';
import { QueryGoalUseCase } from '../../domain/use-cases/query-goal.use-case';
import { UpdateGoalStatusUseCase } from '../../domain/use-cases/update-goal-status.use-case';
import {
  ClearGoalResponseSchema,
  ClearGoalSchema,
  GoalListResponseSchema,
  type GoalResponse,
  GoalResponseSchema,
  ListGoalsSchema,
  QueryGoalSchema,
  toGoalResponse,
  UpdateGoalStatusSchema,
} from '../dtos/goal.dto';

@Router()
export class GoalRouter {
  constructor(
    @InjectPinoLogger(GoalRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryGoalUseCase: QueryGoalUseCase,
    private readonly updateGoalStatusUseCase: UpdateGoalStatusUseCase,
    private readonly clearGoalUseCase: ClearGoalUseCase,
    private readonly listGoalsUseCase: ListGoalsUseCase,
  ) {}

  @Query({ input: QueryGoalSchema, output: GoalResponseSchema.nullable() })
  async queryGoal(@Input() input: { conversationId: string }): Promise<GoalResponse | null> {
    this.logger.info(`Querying goal for conversation ${input.conversationId}`);
    const goal = await this.queryGoalUseCase.execute(input.conversationId).catch(throwDomainError);
    return goal ? toGoalResponse(goal) : null;
  }

  @Mutation({ input: UpdateGoalStatusSchema, output: GoalResponseSchema.nullable() })
  async updateGoalStatus(@Input() input: { conversationId: string; status: GoalResponse['status']; evidence?: string | null }): Promise<GoalResponse | null> {
    this.logger.info(`Updating goal status for conversation ${input.conversationId} to ${input.status}`);
    const goal = await this.updateGoalStatusUseCase.execute(input).catch(throwDomainError);
    return goal ? toGoalResponse(goal) : null;
  }

  @Mutation({ input: ClearGoalSchema, output: ClearGoalResponseSchema })
  async clearGoal(@Input() input: { conversationId: string }): Promise<{ cleared: boolean }> {
    this.logger.info(`Clearing goal for conversation ${input.conversationId}`);
    return { cleared: await this.clearGoalUseCase.execute(input.conversationId).catch(throwDomainError) };
  }

  @Query({ input: ListGoalsSchema, output: GoalListResponseSchema })
  async queryGoals(@Input() input: { projectId: string; status?: GoalResponse['status'] }): Promise<GoalResponse[]> {
    this.logger.info(`Listing goals for project ${input.projectId}`);
    const goals = await this.listGoalsUseCase.execute(input.projectId, input.status).catch(throwDomainError);
    return goals.map(toGoalResponse);
  }
}
