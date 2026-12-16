import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Options, type ProcedureOptions, Query, Router, Subscription } from 'nestjs-trpc';
import type { WorkspaceSelection } from '@/server/lilka/projects/worktrees/domain/workspace-selection';
import { TerminalSessionService } from '../../domain/services/terminal-session.service';
import { CreateTerminalSessionUseCase } from '../../domain/use-cases/create-terminal-session.use-case';
import { DestroyTerminalSessionUseCase } from '../../domain/use-cases/destroy-terminal-session.use-case';
import { ListTerminalSessionsUseCase } from '../../domain/use-cases/list-terminal-sessions.use-case';
import { ResizeTerminalUseCase } from '../../domain/use-cases/resize-terminal.use-case';
import { SubscribeTerminalOutputUseCase } from '../../domain/use-cases/subscribe-terminal-output.use-case';
import { SubscribeTerminalSessionsUseCase } from '../../domain/use-cases/subscribe-terminal-sessions.use-case';
import { WriteTerminalInputUseCase } from '../../domain/use-cases/write-terminal-input.use-case';
import {
  CreateTerminalInput,
  TerminalDestroyInput,
  TerminalResizeInput,
  TerminalSessionListResponseSchema,
  TerminalSessionProcessesInput,
  TerminalSessionProcessesResponseSchema,
  TerminalSessionResponseSchema,
  TerminalStopProcessInput,
  TerminalSubscribeInput,
  TerminalSuccessResponseSchema,
  TerminalWriteInput,
} from '../dtos/terminal.dto';

@Router()
export class TerminalRouter {
  constructor(
    @InjectPinoLogger(TerminalRouter.name)
    private readonly logger: PinoLogger,
    private readonly createTerminalSessionUseCase: CreateTerminalSessionUseCase,
    private readonly writeTerminalInputUseCase: WriteTerminalInputUseCase,
    private readonly resizeTerminalUseCase: ResizeTerminalUseCase,
    private readonly destroyTerminalSessionUseCase: DestroyTerminalSessionUseCase,
    private readonly listTerminalSessionsUseCase: ListTerminalSessionsUseCase,
    private readonly subscribeTerminalOutputUseCase: SubscribeTerminalOutputUseCase,
    private readonly subscribeTerminalSessionsUseCase: SubscribeTerminalSessionsUseCase,
    private readonly terminalSessionService: TerminalSessionService,
  ) {}

  @Query({ output: TerminalSessionListResponseSchema })
  async listSessions() {
    this.logger.info('input={}');
    const sessions = this.listTerminalSessionsUseCase.execute();
    this.logger.debug(`completed count=${sessions.length}`);
    return sessions;
  }

  @Query({ input: TerminalSessionProcessesInput, output: TerminalSessionProcessesResponseSchema })
  async listSessionProcesses(@Input() data: { sessionId: string }) {
    return this.terminalSessionService.listSessionProcesses(data.sessionId);
  }

  @Mutation({ input: TerminalStopProcessInput, output: TerminalSuccessResponseSchema })
  async stopSessionProcess(@Input() data: { sessionId: string; pid: number }) {
    const success = await this.terminalSessionService.stopSessionProcess(data.sessionId, data.pid);
    return { success };
  }

  @Mutation({ input: CreateTerminalInput, output: TerminalSessionResponseSchema })
  async createSession(
    @Input()
    data: { cols: number; rows: number; projectId: string; worktreePath?: string; repositoryPath?: string; selection?: WorkspaceSelection },
  ) {
    this.logger.debug(`input=${JSON.stringify({ cols: data.cols, rows: data.rows, projectId: data.projectId })}`);

    const session = await this.createTerminalSessionUseCase.execute(data);
    this.logger.debug(`completed id=${session.id}`);
    return session;
  }

  @Mutation({ input: TerminalWriteInput, output: TerminalSuccessResponseSchema })
  async write(@Input() data: { sessionId: string; data: string }) {
    this.logger.info(`Writing to terminal session ${data.sessionId}`);

    this.writeTerminalInputUseCase.execute(data.sessionId, data.data);

    return { success: true };
  }

  @Mutation({ input: TerminalResizeInput, output: TerminalSuccessResponseSchema })
  async resize(@Input() data: { sessionId: string; cols: number; rows: number }) {
    this.logger.info(`Resizing terminal session ${data.sessionId}`);

    this.resizeTerminalUseCase.execute(data.sessionId, { cols: data.cols, rows: data.rows });

    return { success: true };
  }

  @Mutation({ input: TerminalDestroyInput, output: TerminalSuccessResponseSchema })
  async destroySession(@Input() data: { sessionId: string }) {
    this.logger.info(`Destroying terminal session ${data.sessionId}`);

    this.destroyTerminalSessionUseCase.execute(data.sessionId);

    return { success: true };
  }

  // Do not declare `output` here — nestjs-trpc validates the async generator stream
  // against a single-item schema and emits serialized-error on the SSE wire.
  @Subscription({ input: TerminalSubscribeInput })
  async *subscribe(@Input() data: { sessionId: string }, @Options() options: ProcedureOptions) {
    this.logger.info(`Subscribing to terminal session ${data.sessionId}`);
    try {
      yield* this.subscribeTerminalOutputUseCase.execute(data.sessionId, options.signal);
      this.logger.debug(`completed sessionId=${data.sessionId}`);
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Subscription()
  async *subscribeSessions(@Options() options: ProcedureOptions) {
    this.logger.info('input={}');
    try {
      yield* this.subscribeTerminalSessionsUseCase.execute(options.signal);
      this.logger.debug('completed');
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
