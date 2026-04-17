import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { LanguageServerContract } from '../contracts/language-server.contract';

export interface SendLspMessageInput {
  sessionId: string;
  message: unknown;
}

@Injectable()
export class SendLspMessageUseCase {
  constructor(
    @Inject(LanguageServerContract) private readonly languageServer: LanguageServerContract,
    private readonly logger: PinoLogger,
  ) {}

  execute(input: SendLspMessageInput): void {
    this.logger.info(`input=${JSON.stringify({ sessionId: input.sessionId })}`);
    try {
      this.languageServer.send(input.sessionId, input.message);
      this.logger.info(`completed`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
