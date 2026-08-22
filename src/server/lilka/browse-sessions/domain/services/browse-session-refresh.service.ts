import { Injectable, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { EnvAdapter } from '@/server/shared/modules/env/env.adapter';
import { BrowseCliPort } from '../contracts/browse-cli.port';
import { BrowseSessionRepository } from '../repositories/browse-session.repository';

@Injectable()
export class BrowseSessionRefreshService implements OnApplicationBootstrap, OnApplicationShutdown {
  private interval: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly repository: BrowseSessionRepository,
    private readonly browseCli: BrowseCliPort,
    private readonly env: EnvAdapter,
    @InjectPinoLogger(BrowseSessionRefreshService.name)
    private readonly logger: PinoLogger,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.env.browseSessionRefreshEnabled) return;
    this.interval = setInterval(() => void this.tick(), this.env.browseSessionRefreshPollIntervalMs);
    this.interval.unref?.();
  }

  onApplicationShutdown(): void {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
  }

  async tick(now = new Date()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const sessions = await this.repository.findRefreshable(now);
      for (const session of sessions) {
        await this.refresh(session.id);
      }
    } finally {
      this.running = false;
    }
  }

  async refresh(sessionId: string): Promise<void> {
    const session = await this.repository.findById(sessionId);
    if (!session || !session.refreshEnabled || !['active', 'created'].includes(session.status)) return;
    this.logger.info(`Refreshing browse session id=${session.id}`);
    try {
      const url = session.refreshUrl ?? session.lastUrl;
      if (url) {
        await this.browseCli.open(session, url, { wait: 'domcontentloaded', timeoutMs: 20_000 });
      } else {
        await this.browseCli.get(session, 'title');
      }
      await this.repository.update({
        id: session.id,
        status: 'active',
        lastRefreshAt: new Date(),
        lastUsedAt: new Date(),
        metadata: { ...(session.metadata ?? {}), refreshError: null },
      });
      this.logger.info(`Browse session refreshed id=${session.id}`);
    } catch (error) {
      const message = error instanceof Error && error.message.trim() ? error.message : String(error);
      await this.repository.update({
        id: session.id,
        status: session.status,
        lastRefreshAt: new Date(),
        metadata: { ...(session.metadata ?? {}), refreshError: message },
      });
      this.logger.warn(`Browse session refresh failed id=${session.id} error=${message}`);
    }
  }
}
