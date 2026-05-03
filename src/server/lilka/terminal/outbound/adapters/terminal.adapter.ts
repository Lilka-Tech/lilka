import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { TerminalServiceContract } from '../../domain/contracts/terminal-service.contract';
import type { TerminalResize, TerminalSession } from '../../domain/dtos/terminal.dto';
import { TerminalService } from '../../domain/services/terminal.service';

@Injectable()
export class TerminalAdapter implements TerminalServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly terminalService: TerminalService,
  ) {}

  async create(options: { cols: number; rows: number; cwd: string }): Promise<Result<TerminalSession>> {
    return ResultHelper.executeWithLogs(this.logger, `cols=${options.cols} rows=${options.rows}`, async () => {
      return this.terminalService.create(options);
    });
  }

  async write(sessionId: string, data: string): Promise<Result<void>> {
    return ResultHelper.executeWithLogs(this.logger, `sessionId=${sessionId}`, async () => {
      return this.terminalService.write(sessionId, data);
    });
  }

  async resize(sessionId: string, size: TerminalResize): Promise<Result<void>> {
    return ResultHelper.executeWithLogs(this.logger, `sessionId=${sessionId}`, async () => {
      return this.terminalService.resize(sessionId, size);
    });
  }

  async onData(sessionId: string, callback: (data: string) => void, options?: { replay?: boolean }): Promise<Result<void>> {
    return ResultHelper.executeWithLogs(this.logger, `sessionId=${sessionId}`, async () => {
      return this.terminalService.onData(sessionId, callback, options);
    });
  }

  async offData(sessionId: string, callback: (data: string) => void): Promise<Result<void>> {
    return ResultHelper.executeWithLogs(this.logger, `sessionId=${sessionId}`, async () => {
      return this.terminalService.offData(sessionId, callback);
    });
  }

  async get(sessionId: string): Promise<Result<TerminalSession>> {
    return ResultHelper.executeWithLogs(this.logger, `sessionId=${sessionId}`, async () => {
      const session = this.terminalService.get(sessionId);
      if (!session) {
        throw new Error(`Terminal session ${sessionId} not found`);
      }
      return session;
    });
  }

  async list(): Promise<Result<TerminalSession[]>> {
    return ResultHelper.executeWithLogs(this.logger, `input=`, async () => {
      return this.terminalService.list();
    });
  }

  async destroy(sessionId: string): Promise<Result<void>> {
    return ResultHelper.executeWithLogs(this.logger, `sessionId=${sessionId}`, async () => {
      return this.terminalService.destroy(sessionId);
    });
  }

  async destroyAll(): Promise<Result<void>> {
    return ResultHelper.executeWithLogs(this.logger, `input=`, async () => {
      return this.terminalService.destroyAll();
    });
  }
}
