import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Result, ResultHelper } from '@/server/shared/helpers/result.helper';
import { TerminalServiceContract } from '../../domain/contracts/terminal-service.contract';
import { TerminalService } from '../../domain/services/terminal.service';
import type { TerminalResize, TerminalSession } from '../../domain/types/terminal.types';

@Injectable()
export class TerminalAdapter extends TerminalServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly terminalService: TerminalService,
  ) {
    super();
    this.logger.setContext(TerminalAdapter.name);
  }

  async create(options: {
    cols: number;
    rows: number;
    cwd: string;
  }): Promise<Result<TerminalSession>> {
    this.logger.info('Creating terminal session via adapter');
    return ResultHelper.wrap(Promise.resolve(this.terminalService.create(options)));
  }

  async write(sessionId: string, data: string): Promise<Result<void>> {
    this.logger.info(`Writing to terminal session ${sessionId} via adapter`);
    return ResultHelper.wrap(Promise.resolve(this.terminalService.write(sessionId, data)));
  }

  async resize(sessionId: string, size: TerminalResize): Promise<Result<void>> {
    this.logger.info(`Resizing terminal session ${sessionId} via adapter`);
    return ResultHelper.wrap(Promise.resolve(this.terminalService.resize(sessionId, size)));
  }

  async onData(sessionId: string, callback: (data: string) => void): Promise<Result<void>> {
    this.logger.info(`Registering data listener for terminal session ${sessionId} via adapter`);
    return ResultHelper.wrap(Promise.resolve(this.terminalService.onData(sessionId, callback)));
  }

  async offData(sessionId: string, callback: (data: string) => void): Promise<Result<void>> {
    this.logger.info(`Unregistering data listener for terminal session ${sessionId} via adapter`);
    return ResultHelper.wrap(Promise.resolve(this.terminalService.offData(sessionId, callback)));
  }

  async get(sessionId: string): Promise<Result<TerminalSession>> {
    this.logger.info(`Fetching terminal session ${sessionId} via adapter`);
    const session = this.terminalService.get(sessionId);
    if (!session) {
      return ResultHelper.fail(new Error(`Terminal session ${sessionId} not found`));
    }
    return ResultHelper.ok(session);
  }

  async list(): Promise<Result<TerminalSession[]>> {
    this.logger.info('Listing terminal sessions via adapter');
    return ResultHelper.wrap(Promise.resolve(this.terminalService.list()));
  }

  async destroy(sessionId: string): Promise<Result<void>> {
    this.logger.info(`Destroying terminal session ${sessionId} via adapter`);
    return ResultHelper.wrap(Promise.resolve(this.terminalService.destroy(sessionId)));
  }

  async destroyAll(): Promise<Result<void>> {
    this.logger.info('Destroying all terminal sessions via adapter');
    return ResultHelper.wrap(Promise.resolve(this.terminalService.destroyAll()));
  }
}
