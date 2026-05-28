import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import { z } from 'zod';
import { CreateTerminalInput, TerminalDestroyInput, TerminalResizeInput, TerminalSubscribeInput, TerminalWriteInput } from '../../domain/dtos/terminal.dto';
import { CreateTerminalSessionUseCase } from '../../domain/use-cases/create-terminal-session.use-case';
import { DestroyTerminalSessionUseCase } from '../../domain/use-cases/destroy-terminal-session.use-case';
import { ListTerminalSessionsUseCase } from '../../domain/use-cases/list-terminal-sessions.use-case';
import { ResizeTerminalUseCase } from '../../domain/use-cases/resize-terminal.use-case';
import { SubscribeTerminalOutputUseCase } from '../../domain/use-cases/subscribe-terminal-output.use-case';
import { SubscribeTerminalSessionsUseCase } from '../../domain/use-cases/subscribe-terminal-sessions.use-case';
import { WriteTerminalInputUseCase } from '../../domain/use-cases/write-terminal-input.use-case';
import { TerminalResponseDto } from '../response-dtos/terminal.response-dto';

@Router({ alias: 'terminalRouter' })
export class TerminalRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly createTerminalSessionUseCase: CreateTerminalSessionUseCase,
    private readonly writeTerminalInputUseCase: WriteTerminalInputUseCase,
    private readonly resizeTerminalUseCase: ResizeTerminalUseCase,
    private readonly destroyTerminalSessionUseCase: DestroyTerminalSessionUseCase,
    private readonly listTerminalSessionsUseCase: ListTerminalSessionsUseCase,
    private readonly subscribeTerminalOutputUseCase: SubscribeTerminalOutputUseCase,
    private readonly subscribeTerminalSessionsUseCase: SubscribeTerminalSessionsUseCase,
  ) {}

  @Query({ output: TerminalResponseDto.TerminalSessionListResponse })
  async listSessions() {
    this.logger.info('Listing terminal sessions');

    return this.listTerminalSessionsUseCase.execute();
  }

  @Mutation({ input: CreateTerminalInput, output: TerminalResponseDto.TerminalSessionResponse })
  async createSession(@Input() data: { cols: number; rows: number; cwd: string }) {
    this.logger.info(`Creating terminal session in ${data.cwd}`);

    return this.createTerminalSessionUseCase.execute(data);
  }

  @Mutation({ input: TerminalWriteInput, output: z.object({ success: z.boolean() }) })
  async write(@Input() data: { sessionId: string; data: string }) {
    this.logger.info(`Writing to terminal session ${data.sessionId}`);

    await this.writeTerminalInputUseCase.execute(data.sessionId, data.data);

    return { success: true };
  }

  @Mutation({ input: TerminalResizeInput, output: z.object({ success: z.boolean() }) })
  async resize(@Input() data: { sessionId: string; cols: number; rows: number }) {
    this.logger.info(`Resizing terminal session ${data.sessionId}`);

    await this.resizeTerminalUseCase.execute(data.sessionId, { cols: data.cols, rows: data.rows });

    return { success: true };
  }

  @Mutation({ input: TerminalDestroyInput, output: z.object({ success: z.boolean() }) })
  async destroySession(@Input() data: { sessionId: string }) {
    this.logger.info(`Destroying terminal session ${data.sessionId}`);

    await this.destroyTerminalSessionUseCase.execute(data.sessionId);

    return { success: true };
  }

  @Subscription({ input: TerminalSubscribeInput })
  async *subscribe(@Input() data: { sessionId: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      yield* this.subscribeTerminalOutputUseCase.execute(data.sessionId);
      this.logger.info(`completed`);
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Subscription()
  async *subscribeSessions() {
    this.logger.info('input={}');
    try {
      yield* this.subscribeTerminalSessionsUseCase.execute();
      this.logger.info('completed');
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
