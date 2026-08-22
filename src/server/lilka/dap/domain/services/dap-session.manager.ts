import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DapContract } from '../contracts/dap.contract';
import { DapFactory } from '../contracts/dap.factory';

@Injectable()
export class DapSessionManager {
  private sessions = new Map<string, { adapter: DapContract; lastAccessed: number; timeout: NodeJS.Timeout }>();
  private readonly TIMEOUT_MS = 5 * 60 * 1000;

  constructor(
    @InjectPinoLogger(DapSessionManager.name)
    private readonly logger: PinoLogger,
    private readonly dapFactory: DapFactory,
  ) {}

  createSession(id: string): DapContract {
    this.logger.info(`Creating DAP session ${id}`);
    const adapter = this.dapFactory.create();
    this.sessions.set(id, {
      adapter,
      lastAccessed: Date.now(),
      timeout: setTimeout(() => this.cleanup(id), this.TIMEOUT_MS),
    });
    return adapter;
  }

  getSession(id: string): DapContract | undefined {
    const session = this.sessions.get(id);
    if (session) {
      clearTimeout(session.timeout);
      session.lastAccessed = Date.now();
      session.timeout = setTimeout(() => this.cleanup(id), this.TIMEOUT_MS);
      return session.adapter;
    }
    return undefined;
  }

  private cleanup(id: string): void {
    this.logger.info(`Cleaning up DAP session ${id} due to timeout`);
    const session = this.sessions.get(id);
    if (session) {
      session.adapter.disconnect().catch((e) => this.logger.error(`Error disconnecting DAP adapter ${id}: ${e}`));
      this.sessions.delete(id);
    }
  }

  async disconnectSession(id: string): Promise<void> {
    const session = this.sessions.get(id);
    if (session) {
      clearTimeout(session.timeout);
      await session.adapter.disconnect();
      this.sessions.delete(id);
    }
  }
}
