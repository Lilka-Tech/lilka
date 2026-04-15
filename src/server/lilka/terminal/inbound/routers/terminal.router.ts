import { Inject } from '@nestjs/common';
import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import {
  CreateTerminalInput,
  TerminalDestroyInput,
  TerminalResizeInput,
  TerminalSubscribeInput,
  TerminalWriteInput,
} from '../../domain/dtos/terminal.dto';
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
  listSessions() {
    return this.listTerminalSessionsUseCase.execute();
  }

  @Mutation({ input: CreateTerminalInput, output: TerminalResponseDto.TerminalSessionResponse })
  createSession(@Input() data: { cols: number; rows: number; cwd: string }) {
    return this.createTerminalSessionUseCase.execute(data);
  }

  @Mutation({ input: TerminalWriteInput })
  write(@Input() data: { sessionId: string; data: string }) {
    this.writeTerminalInputUseCase.execute(data.sessionId, data.data);
  }

  @Mutation({ input: TerminalResizeInput })
  resize(@Input() data: { sessionId: string; cols: number; rows: number }) {
    this.resizeTerminalUseCase.execute(data.sessionId, { cols: data.cols, rows: data.rows });
  }

  @Mutation({ input: TerminalDestroyInput })
  destroySession(@Input() sessionId: string) {
    this.destroyTerminalSessionUseCase.execute(sessionId);
  }

  @Subscription({ input: TerminalSubscribeInput, output: TerminalResponseDto.TerminalDataResponse })
  async *subscribe(@Input() sessionId: string) {
    yield* this.subscribeTerminalOutputUseCase.execute(sessionId);
  }
}
