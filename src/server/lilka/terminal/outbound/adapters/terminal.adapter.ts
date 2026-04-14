import { Injectable, Logger } from '@nestjs/common';
import { Result, ResultHelper } from '@/server/shared/common/result.helper';
import { TerminalServiceContract } from '../../domain/contracts/terminal-service.contract';
import { TerminalService } from '../../domain/services/terminal.service';
import type { TerminalResize, TerminalSession } from '../../domain/types/terminal.types';

@Injectable()
export class TerminalAdapter extends TerminalServiceContract {
  private readonly logger = new Logger(TerminalAdapter.name);

  constructor(private readonly terminalService: TerminalService) {
    super();
  }

  async create(options: {
    cols: number;
    rows: number;
    cwd: string;
  }): Promise<Result<TerminalSession>> {
    this.logger.log('Creating terminal session via adapter');
    return ResultHelper.wrap(Promise.resolve(this.terminalService.create(options)));
  }

  async write(sessionId: string, data: string): Promise<Result<void>> {
    this.logger.log(`Writing to terminal session ${sessionId} via adapter`);
    return ResultHelper.wrap(Promise.resolve(this.terminalService.write(sessionId, data)));
  }

  async resize(sessionId: string, size: TerminalResize): Promise<Result<void>> {
    this.logger.log(`Resizing terminal session ${sessionId} via adapter`);
    return ResultHelper.wrap(Promise.resolve(this.terminalService.resize(sessionId, size)));
  }

  async onData(sessionId: string, callback: (data: string) => void): Promise<Result<void>> {
    this.logger.log(`Registering data listener for terminal session ${sessionId} via adapter`);
    return ResultHelper.wrap(Promise.resolve(this.terminalService.onData(sessionId, callback)));
  }

  async offData(sessionId: string, callback: (data: string) => void): Promise<Result<void>> {
    this.logger.log(`Unregistering data listener for terminal session ${sessionId} via adapter`);
    return ResultHelper.wrap(Promise.resolve(this.terminalService.offData(sessionId, callback)));
  }

  async get(sessionId: string): Promise<Result<TerminalSession>> {
    this.logger.log(`Fetching terminal session ${sessionId} via adapter`);
    const session = this.terminalService.get(sessionId);
    if (!session) {
      return ResultHelper.fail(new Error(`Terminal session ${sessionId} not found`));
    }
    return ResultHelper.ok(session);
  }

  async list(): Promise<Result<TerminalSession[]>> {
    this.logger.log('Listing terminal sessions via adapter');
    return ResultHelper.wrap(Promise.resolve(this.terminalService.list()));
  }

  async destroy(sessionId: string): Promise<Result<void>> {
    this.logger.log(`Destroying terminal session ${sessionId} via adapter`);
    return ResultHelper.wrap(Promise.resolve(this.terminalService.destroy(sessionId)));
  }

  async destroyAll(): Promise<Result<void>> {
    this.logger.log('Destroying all terminal sessions via adapter');
    return ResultHelper.wrap(Promise.resolve(this.terminalService.destroyAll()));
  }
}
