import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { LanguageServerContract } from '../contracts/language-server.contract';
import type { LspSession } from '../types/lsp.types';

@Injectable()
export class ListLspSessionsUseCase {
  constructor(
    @Inject(LanguageServerContract) private readonly languageServer: LanguageServerContract,
    private readonly logger: PinoLogger,
  ) {}

  execute(): LspSession[] {
    this.logger.info(`input={}`);
    try {
      const sessions = this.languageServer.list();
      this.logger.info(`completed count=${sessions.length}`);
      return sessions;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
