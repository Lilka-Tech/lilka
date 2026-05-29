import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { QueryMemoryStrategiesUseCase } from '../../domain/use-cases/query-memory-strategies.use-case';
import { UpdateMemoryStrategyUseCase } from '../../domain/use-cases/update-memory-strategy.use-case';
import {
  MemoryStrategyListResponseSchema,
  MemoryStrategyResponseSchema,
  toMemoryStrategyListResponse,
  toMemoryStrategyResponse,
  type UpdateMemoryStrategyInput,
  UpdateMemoryStrategySchema,
} from '../dtos/memory-strategy.dto';

@Router()
export class MemoryStrategyRouter {
  constructor(
    @InjectPinoLogger(MemoryStrategyRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryMemoryStrategiesUseCase: QueryMemoryStrategiesUseCase,
    private readonly updateMemoryStrategyUseCase: UpdateMemoryStrategyUseCase,
  ) {}

  @Query({ output: MemoryStrategyListResponseSchema })
  async queryStrategies() {
    this.logger.info('Querying memory strategies');
    const strategies = await this.queryMemoryStrategiesUseCase.execute();
    return toMemoryStrategyListResponse(strategies);
  }

  @Mutation({ input: UpdateMemoryStrategySchema, output: MemoryStrategyResponseSchema })
  async updateStrategy(@Input() input: UpdateMemoryStrategyInput) {
    this.logger.info(`Updating memory strategy ${input.id}`);
    const strategy = await this.updateMemoryStrategyUseCase.execute(input);
    return toMemoryStrategyResponse(strategy);
  }
}
