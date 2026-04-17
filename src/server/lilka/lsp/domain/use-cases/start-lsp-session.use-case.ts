import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { LanguageServerContract } from '../contracts/language-server.contract';
import type { LspSession } from '../types/lsp.types';

export interface StartLspSessionInput {
  rootPath: string;
  languageId?: string;
}

@Injectable()
export class StartLspSessionUseCase {
  constructor(
    @Inject(LanguageServerContract) private readonly languageServer: LanguageServerContract,
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: StartLspSessionInput): Promise<LspSession> {
    this.logger.info(`input=${JSON.stringify({ rootPath: input.rootPath, languageId: input.languageId })}`);
    try {
      const session = await this.languageServer.start(input);
      this.logger.info(`completed sessionId=${session.id}`);
      return session;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
