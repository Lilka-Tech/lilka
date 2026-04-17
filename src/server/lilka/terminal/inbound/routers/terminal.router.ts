import { Inject } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import { z } from 'zod';
import { CreateTerminalInput, TerminalDestroyInput, TerminalResizeInput, TerminalSubscribeInput, TerminalWriteInput } from '../../domain/dtos/terminal.dto';
import { CreateTerminalSessionUseCase } from '../../domain/use-cases/create-terminal-session.use-case';
import { DestroyTerminalSessionUseCase } from '../../domain/use-cases/destroy-terminal-session.use-case';
import { ListTerminalSessionsUseCase } from '../../domain/use-cases/list-terminal-sessions.use-case';
import { ResizeTerminalUseCase } from '../../domain/use-cases/resize-terminal.use-case';
import { SubscribeTerminalOutputUseCase } from '../../domain/use-cases/subscribe-terminal-output.use-case';
import { WriteTerminalInputUseCase } from '../../domain/use-cases/write-terminal-input.use-case';
import { TerminalResponseDto } from '../response-dtos/terminal.response-dto';

@Router({ alias: 'terminalRouter' })
export class TerminalRouter {
  constructor(
    private readonly logger: PinoLogger,
    @Inject(CreateTerminalSessionUseCase)
    private readonly createTerminalSessionUseCase: CreateTerminalSessionUseCase,
    @Inject(WriteTerminalInputUseCase)
    private readonly writeTerminalInputUseCase: WriteTerminalInputUseCase,
    @Inject(ResizeTerminalUseCase)
    private readonly resizeTerminalUseCase: ResizeTerminalUseCase,
    @Inject(DestroyTerminalSessionUseCase)
    private readonly destroyTerminalSessionUseCase: DestroyTerminalSessionUseCase,
    @Inject(ListTerminalSessionsUseCase)
    private readonly listTerminalSessionsUseCase: ListTerminalSessionsUseCase,
    @Inject(SubscribeTerminalOutputUseCase)
    private readonly subscribeTerminalOutputUseCase: SubscribeTerminalOutputUseCase,
  ) {}

  @Query({ output: TerminalResponseDto.TerminalSessionListResponse })
  async listSessions() {
    this.logger.info(`input={}`);
    try {
      const result = await this.listTerminalSessionsUseCase.execute();
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({ input: CreateTerminalInput, output: TerminalResponseDto.TerminalSessionResponse })
  async createSession(@Input() data: { cols: number; rows: number; cwd: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.createTerminalSessionUseCase.execute(data);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({ input: TerminalWriteInput, output: z.object({ success: z.boolean() }) })
  async write(@Input() data: { sessionId: string; data: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      await this.writeTerminalInputUseCase.execute(data.sessionId, data.data);
      this.logger.info(`completed`);
      return { success: true };
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({ input: TerminalResizeInput, output: z.object({ success: z.boolean() }) })
  async resize(@Input() data: { sessionId: string; cols: number; rows: number }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      await this.resizeTerminalUseCase.execute(data.sessionId, { cols: data.cols, rows: data.rows });
      this.logger.info(`completed`);
      return { success: true };
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({ input: TerminalDestroyInput, output: z.object({ success: z.boolean() }) })
  async destroySession(@Input() data: { sessionId: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      await this.destroyTerminalSessionUseCase.execute(data.sessionId);
      this.logger.info(`completed`);
      return { success: true };
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Subscription({ input: TerminalSubscribeInput, output: TerminalResponseDto.TerminalDataResponse })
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
}
