import { PinoLogger } from 'nestjs-pino';
import { Input, Router, Subscription } from 'nestjs-trpc';
import { type StreamInput, SubscriptionStreamInput } from '../../domain/dtos/messages.dto';
import { GenerateStreamUseCase } from '../../domain/use-cases/generate-stream.use-case';

@Router({ alias: 'messageRouter' })
export class MessageRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly generateStreamUseCase: GenerateStreamUseCase,
  ) {}

  @Subscription({
    input: SubscriptionStreamInput,
  })
  async *stream(@Input() data: StreamInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      yield* this.generateStreamUseCase.execute(data);
      this.logger.info(`completed`);
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
