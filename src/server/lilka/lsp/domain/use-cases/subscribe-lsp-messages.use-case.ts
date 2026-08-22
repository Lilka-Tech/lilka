import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { LspContract } from '../contracts/lsp.contract';
import { LspEntity } from '../entities/lsp.entity';

@Injectable()
export class SubscribeLspMessagesUseCase {
  constructor(
    private readonly lsp: LspContract,
    @InjectPinoLogger(SubscribeLspMessagesUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async *execute(input: LspEntity, signal?: AbortSignal): AsyncGenerator<LspEntity, void, unknown> {
    this.logger.debug(`input=${JSON.stringify({ rootPath: input.rootPath, languageId: input.languageId })}`);
    try {
      yield* this.lsp.subscribeLsp(input, signal);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    } finally {
      this.logger.debug(`completed languageId=${input.languageId}`);
    }
  }
}
