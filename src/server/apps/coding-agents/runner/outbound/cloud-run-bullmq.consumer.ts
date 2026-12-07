import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { Worker } from 'bullmq';
import IORedis from 'ioredis';
import { CLOUD_RUN_QUEUE_NAME, type CloudRunEnqueuePayload } from '@/server/apps/coding-agents/cloud-tasks/outbound/cloud-run-bullmq.producer';
import { RunnerLoopService } from '../domain/runner-loop.service';

/**
 * Optional BullMQ wake-up layer. Jobs remain claimed from the Postgres outbox; Redis only accelerates polling.
 */
@Injectable()
export class CloudRunBullmqConsumer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(CloudRunBullmqConsumer.name);
  private readonly enabled = Boolean(process.env.REDIS_URL?.trim());
  private worker?: Worker;
  private connection?: IORedis;

  constructor(private readonly loop: RunnerLoopService) {}

  onApplicationBootstrap(): void {
    if (!this.enabled) return;
    const redisUrl = process.env.REDIS_URL!.trim();
    this.connection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
    this.worker = new Worker<CloudRunEnqueuePayload>(
      CLOUD_RUN_QUEUE_NAME,
      async (job) => {
        this.logger.debug(`bullmq wake runId="${job.data.runId}" tenantId="${job.data.tenantId}"`);
        this.loop.wake();
      },
      { connection: this.connection, concurrency: 1 },
    );
    this.worker.on('error', (error) => this.logger.error(error instanceof Error ? error.stack : String(error)));
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.connection?.quit();
  }
}
