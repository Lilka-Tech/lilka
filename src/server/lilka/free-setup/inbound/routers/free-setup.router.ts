import { TRPCError } from '@trpc/server';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { FreeSetupOrchestrator } from '../../domain/services/free-setup-orchestrator.service';
import { type ApplyFreeApiKeyInput, ApplyFreeApiKeyResponseSchema, ApplyFreeApiKeySchema, FreeSetupDescriptionSchema } from '../dtos/free-setup.dto';

/** tRPC surface for the "Configurar Lilka Free" HTTP providers wizard. */
@Router()
export class FreeSetupRouter {
  constructor(
    @InjectPinoLogger(FreeSetupRouter.name)
    private readonly logger: PinoLogger,
    private readonly orchestrator: FreeSetupOrchestrator,
  ) {}

  @Query({ output: FreeSetupDescriptionSchema })
  async describeFreeSetup() {
    return this.orchestrator.describe();
  }

  @Mutation({ input: ApplyFreeApiKeySchema, output: ApplyFreeApiKeyResponseSchema })
  async applyFreeApiKey(@Input() data: ApplyFreeApiKeyInput) {
    this.logger.info(`Applying free-tier API key for ${data.provider}`);
    try {
      return await this.orchestrator.applyApiKey(data.provider, data.apiKey, data.accountId);
    } catch (error) {
      throw toTrpcError(error);
    }
  }
}

function toTrpcError(error: unknown): TRPCError {
  const message = error instanceof Error ? error.message : String(error);
  return new TRPCError({ code: 'BAD_REQUEST', message, cause: error instanceof Error ? error : undefined });
}
