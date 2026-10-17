import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';

export const CLOUD_RUN_QUEUE_NAME = 'lilka-cloud-runs';

export type CloudRunEnqueuePayload = {
  runId: string;
  tenantId: string;
  deploymentRevisionId: string;
  priority: number;
};

/**
 * Optional BullMQ dispatch layer. When REDIS_URL is unset, enqueue is a no-op and Postgres outbox remains SoT.
 */
@Injectable()
export class CloudRunBullmqProducer implements OnModuleDestroy {
  private readonly logger = new Logger(CloudRunBullmqProducer.name);
  private readonly enabled = Boolean(process.env.REDIS_URL?.trim());
  private queue?: Queue;
  private connection?: IORedis;

  private getQueue(): Queue | null {
    if (!this.enabled) return null;
    if (!this.queue) {
      const redisUrl = process.env.REDIS_URL!.trim();
      this.connection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
      this.queue = new Queue(CLOUD_RUN_QUEUE_NAME, {
        connection: this.connection,
      });
    }
    return this.queue;
  }

  async enqueue(payload: CloudRunEnqueuePayload): Promise<void> {
    const queue = this.getQueue();
    if (!queue) return;
    await queue.add('dispatch', payload, {
      jobId: payload.runId,
      priority: payload.priority,
      removeOnComplete: true,
      removeOnFail: false,
    });
    this.logger.debug(`bullmq enqueue runId="${payload.runId}" tenantId="${payload.tenantId}" revisionId="${payload.deploymentRevisionId}"`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue?.close();
    await this.connection?.quit();
  }
}
