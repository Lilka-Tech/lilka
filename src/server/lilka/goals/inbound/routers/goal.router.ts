import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { ChangeGoalStatusUseCase } from '../../domain/use-cases/change-goal-status.use-case';
import { CreateGoalUseCase } from '../../domain/use-cases/create-goal.use-case';
import { QueryGoalByIdUseCase } from '../../domain/use-cases/query-goal-by-id.use-case';
import { QueryGoalsUseCase } from '../../domain/use-cases/query-goals.use-case';
import { UpdateGoalUseCase } from '../../domain/use-cases/update-goal.use-case';
import {
  type ChangeGoalStatusInput,
  ChangeGoalStatusSchema,
  type CreateGoalInput,
  CreateGoalSchema,
  GoalListResponseSchema,
  GoalResponseSchema,
  QueryGoalByIdSchema,
  QueryGoalsSchema,
  toGoalListResponse,
  toGoalResponse,
  type UpdateGoalInput,
  UpdateGoalSchema,
} from '../dtos/goal.dto';

@Router()
export class GoalRouter {
  constructor(
    @InjectPinoLogger(GoalRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryGoalsUseCase: QueryGoalsUseCase,
    private readonly queryGoalByIdUseCase: QueryGoalByIdUseCase,
    private readonly createGoalUseCase: CreateGoalUseCase,
    private readonly updateGoalUseCase: UpdateGoalUseCase,
    private readonly changeGoalStatusUseCase: ChangeGoalStatusUseCase,
  ) {}

  @Query({ input: QueryGoalsSchema, output: GoalListResponseSchema })
  async queryGoals(@Input() input?: { status?: string }) {
    this.logger.info(`input=${JSON.stringify(input ?? {})}`);
    const goals = await this.queryGoalsUseCase.execute(input as never);
    this.logger.info(`completed count=${goals.length}`);
    return toGoalListResponse(goals);
  }

  @Query({ input: QueryGoalByIdSchema, output: GoalResponseSchema.nullable() })
  async queryGoalById(@Input() input: { id: string }) {
    this.logger.info(`input=${JSON.stringify(input)}`);
    const goal = await this.queryGoalByIdUseCase.execute(input.id);
    this.logger.info(`completed found=${Boolean(goal)}`);
    return goal ? toGoalResponse(goal) : null;
  }

  @Mutation({ input: CreateGoalSchema, output: GoalResponseSchema })
  async createGoal(@Input() input: CreateGoalInput) {
    this.logger.info(`input=${JSON.stringify({ title: input.title, executorType: input.executorType })}`);
    const goal = await this.createGoalUseCase.execute(input);
    this.logger.info(`completed id=${goal.id}`);
    return toGoalResponse(goal);
  }

  @Mutation({ input: UpdateGoalSchema, output: GoalResponseSchema.nullable() })
  async updateGoal(@Input() input: UpdateGoalInput) {
    this.logger.info(`input=${JSON.stringify({ id: input.id })}`);
    const goal = await this.updateGoalUseCase.execute(input);
    this.logger.info(`completed found=${Boolean(goal)}`);
    return goal ? toGoalResponse(goal) : null;
  }

  @Mutation({ input: ChangeGoalStatusSchema, output: GoalResponseSchema.nullable() })
  async changeGoalStatus(@Input() input: ChangeGoalStatusInput) {
    this.logger.info(`input=${JSON.stringify(input)}`);
    const goal = await this.changeGoalStatusUseCase.execute(input.id, input.status);
    this.logger.info(`completed found=${Boolean(goal)}`);
    return goal ? toGoalResponse(goal) : null;
  }
}
