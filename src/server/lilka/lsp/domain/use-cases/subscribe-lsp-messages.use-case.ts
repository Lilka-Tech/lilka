import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { LanguageServerContract } from '../contracts/language-server.contract';
import type { LspMessage } from '../types/lsp.types';

@Injectable()
export class SubscribeLspMessagesUseCase {
  constructor(
    @Inject(LanguageServerContract) private readonly languageServer: LanguageServerContract,
    private readonly logger: PinoLogger,
  ) {}

  async *execute(sessionId: string): AsyncGenerator<LspMessage, void, unknown> {
    this.logger.info(`input=${JSON.stringify({ sessionId })}`);
    try {
      yield* this.languageServer.subscribe(sessionId);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    } finally {
      this.logger.info(`completed sessionId=${sessionId}`);
    }
  }
}
