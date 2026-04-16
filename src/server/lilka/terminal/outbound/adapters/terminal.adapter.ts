import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { TerminalServiceContract } from '../../domain/contracts/terminal-service.contract';
import { TerminalService } from '../../domain/services/terminal.service';
import type { TerminalResize, TerminalSession } from '../../domain/types/terminal.types';

@Injectable()
export class TerminalAdapter implements TerminalServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly terminalService: TerminalService,
  ) {}

  async create(options: { cols: number; rows: number; cwd: string }): Promise<Result<TerminalSession>> {
    this.logger.info(`cols=${options.cols} rows=${options.rows}`);
    try {
      const result = await this.terminalService.create(options);
      this.logger.info(`completed`);
      return ResultHelper.ok(result);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  async write(sessionId: string, data: string): Promise<Result<void>> {
    this.logger.info(`sessionId=${sessionId}`);
    try {
      await this.terminalService.write(sessionId, data);
      this.logger.info(`completed`);
      return ResultHelper.ok(undefined);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  async resize(sessionId: string, size: TerminalResize): Promise<Result<void>> {
    this.logger.info(`sessionId=${sessionId}`);
    try {
      await this.terminalService.resize(sessionId, size);
      this.logger.info(`completed`);
      return ResultHelper.ok(undefined);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  async onData(sessionId: string, callback: (data: string) => void): Promise<Result<void>> {
    this.logger.info(`sessionId=${sessionId}`);
    try {
      await this.terminalService.onData(sessionId, callback);
      this.logger.info(`completed`);
      return ResultHelper.ok(undefined);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  async offData(sessionId: string, callback: (data: string) => void): Promise<Result<void>> {
    this.logger.info(`sessionId=${sessionId}`);
    try {
      await this.terminalService.offData(sessionId, callback);
      this.logger.info(`completed`);
      return ResultHelper.ok(undefined);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  async get(sessionId: string): Promise<Result<TerminalSession>> {
    this.logger.info(`sessionId=${sessionId}`);
    try {
      const session = this.terminalService.get(sessionId);
      if (!session) {
        this.logger.info(`completed (not found)`);
        return ResultHelper.fail(new Error(`Terminal session ${sessionId} not found`));
      }
      this.logger.info(`completed`);
      return ResultHelper.ok(session);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  async list(): Promise<Result<TerminalSession[]>> {
    this.logger.info(`input=`);
    try {
      const result = await this.terminalService.list();
      this.logger.info(`completed`);
      return ResultHelper.ok(result);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  async destroy(sessionId: string): Promise<Result<void>> {
    this.logger.info(`sessionId=${sessionId}`);
    try {
      await this.terminalService.destroy(sessionId);
      this.logger.info(`completed`);
      return ResultHelper.ok(undefined);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  async destroyAll(): Promise<Result<void>> {
    this.logger.info(`input=`);
    try {
      await this.terminalService.destroyAll();
      this.logger.info(`completed`);
      return ResultHelper.ok(undefined);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }
}
