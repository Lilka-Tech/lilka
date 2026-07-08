import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Query, Router } from 'nestjs-trpc';
import { QueryAppleIntelligenceStatusUseCase } from '../../domain/use-cases/query-apple-intelligence-status.use-case';
import { AppleIntelligenceStatusResponseSchema } from '../dtos/apple-intelligence.dto';

@Router()
export class AppleIntelligenceRouter {
  constructor(
    @InjectPinoLogger(AppleIntelligenceRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryStatusUseCase: QueryAppleIntelligenceStatusUseCase,
  ) {}

  @Query({
    output: AppleIntelligenceStatusResponseSchema,
  })
  async queryStatus() {
    this.logger.info('Querying Apple Intelligence status');

    return await this.queryStatusUseCase.execute();
  }
}
