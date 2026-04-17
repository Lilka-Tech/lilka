import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { LanguageServerContract } from '../contracts/language-server.contract';

@Injectable()
export class DestroyLspSessionUseCase {
  constructor(
    @Inject(LanguageServerContract) private readonly languageServer: LanguageServerContract,
    private readonly logger: PinoLogger,
  ) {}

  execute(sessionId: string): void {
    this.logger.info(`input=${JSON.stringify({ sessionId })}`);
    try {
      this.languageServer.destroy(sessionId);
      this.logger.info(`completed`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
