import { type ChildProcess, spawn } from 'node:child_process';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ApfelPortFinder } from './apfel-port-finder.service';

export type AppleIntelligenceModel = {
  id: string;
  contextWindow?: number;
  supportsTools: boolean;
  supportsStreaming: boolean;
};

@Injectable()
export class ApfelProcessManager implements OnModuleDestroy {
  private process: ChildProcess | null = null;
  private port: number | null = null;
  private running = false;

  constructor(
    @InjectPinoLogger(ApfelProcessManager.name)
    private readonly logger: PinoLogger,
    private readonly portFinder: ApfelPortFinder,
  ) {}

  async start(): Promise<boolean> {
    if (this.running) return true;

    try {
      const runningPort = await this.portFinder.findRunningPort?.();
      if (runningPort !== null && runningPort !== undefined) {
        this.port = runningPort;
        this.running = true;
        this.logger.info(`Reusing apfel server on port ${runningPort}`);
        return true;
      }

      this.port = await this.portFinder.findAvailablePort();
      this.logger.info(`Starting apfel server on port ${this.port}...`);

      this.process = spawn('apfel', ['--serve', '--port', String(this.port)], {
        detached: true,
        stdio: 'ignore',
      });

      this.process.unref();

      this.process.once('error', (err) => {
        this.logger.warn(`apfel process error: ${err.message}`);
        this.running = false;
      });

      this.process.once('exit', (code) => {
        this.logger.info(`apfel process exited with code ${code}`);
        this.running = false;
      });

      const healthy = await this.waitForHealthy();
      if (!healthy) {
        this.stop();
        return false;
      }

      this.running = true;
      this.logger.info(`apfel server running on port ${this.port}`);
      return true;
    } catch (err) {
      this.logger.warn(`Failed to start apfel: ${err instanceof Error ? err.message : String(err)}`);
      this.stop();
      return false;
    }
  }

  getBaseUrl(): string | null {
    if (!this.running || this.port === null) return null;
    return `http://localhost:${this.port}/v1`;
  }

  getPort(): number | null {
    return this.port;
  }

  async listModels(): Promise<AppleIntelligenceModel[]> {
    const baseUrl = this.getBaseUrl();
    if (!baseUrl) return [];

    try {
      const response = await fetch(`${baseUrl}/models`, {
        signal: AbortSignal.timeout(3_000),
      });
      if (!response.ok) {
        this.logger.warn(`Unable to discover Apple Intelligence models: HTTP ${response.status}`);
        return [];
      }

      const payload: unknown = await response.json();
      if (!this.isModelsResponse(payload)) {
        this.logger.warn('Unable to discover Apple Intelligence models: invalid response payload');
        return [];
      }

      const models = new Map<string, AppleIntelligenceModel>();
      for (const model of payload.data) {
        const parsedModel = this.parseModel(model);
        if (parsedModel) models.set(parsedModel.id, parsedModel);
      }

      return [...models.values()];
    } catch (err) {
      this.logger.warn(`Unable to discover Apple Intelligence models: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }

  stop(): void {
    if (this.process && !this.process.killed) {
      try {
        if (this.process.pid) {
          process.kill(-this.process.pid, 'SIGTERM');
        }
      } catch {
        this.process.kill('SIGTERM');
      }
    }
    this.process = null;
    this.running = false;
    this.port = null;
  }

  onModuleDestroy(): void {
    this.stop();
  }

  private async waitForHealthy(): Promise<boolean> {
    const url = `http://localhost:${this.port}/v1/models`;

    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
        const response = await fetch(url, {
          signal: AbortSignal.timeout(3_000),
        });
        if (response.ok) {
          this.logger.info('apfel health check passed');
          return true;
        }
      } catch {
        this.logger.debug(`apfel health check attempt ${attempt}/5 failed, retrying...`);
      }
    }

    this.logger.warn('apfel health check failed after 5 attempts');
    return false;
  }

  private isModelsResponse(payload: unknown): payload is { data: unknown[] } {
    return typeof payload === 'object' && payload !== null && Array.isArray((payload as { data?: unknown }).data);
  }

  private parseModel(model: unknown): AppleIntelligenceModel | null {
    if (typeof model !== 'object' || model === null) return null;

    const data = model as {
      id?: unknown;
      contextWindow?: unknown;
      supportedParameters?: unknown;
    };
    if (typeof data.id !== 'string' || !data.id.trim()) return null;

    const supportedParameters = Array.isArray(data.supportedParameters)
      ? data.supportedParameters.filter((parameter): parameter is string => typeof parameter === 'string')
      : [];

    return {
      id: data.id.trim(),
      ...(typeof data.contextWindow === 'number' && data.contextWindow > 0 ? { contextWindow: data.contextWindow } : {}),
      supportsTools: supportedParameters.includes('tools'),
      supportsStreaming: supportedParameters.includes('stream'),
    };
  }
}
