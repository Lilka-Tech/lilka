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
  private readonly routes = this.readRoutes();
  private readonly queues = new Map<string, { queue: Queue; connection: IORedis }>();

  private readRoutes(): ReadonlyMap<string, string> | null {
    const raw = process.env.CLOUD_TENANT_REDIS_URLS;
    if (raw === undefined) return null;
    let config: unknown;
    try {
      config = JSON.parse(raw);
    } catch {
      throw new Error('Invalid CLOUD_TENANT_REDIS_URLS map');
    }
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('CLOUD_TENANT_REDIS_URLS must be a tenant-to-Redis map');
    const routes = new Map<string, string>();
    const endpoints = new Set<string>();
    for (const [tenantId, value] of Object.entries(config)) {
      if (!tenantId.trim() || typeof value !== 'string' || !/^rediss?:\/\//.test(value)) throw new Error('Invalid tenant Redis route');
      let endpoint: string;
      try {
        const url = new URL(value);
        endpoint = `${url.hostname.toLowerCase()}:${url.port || '6379'}`;
        if (!url.hostname) throw new Error();
      } catch {
        throw new Error('Invalid tenant Redis route');
      }
      if (endpoints.has(endpoint)) throw new Error('Tenant Redis endpoints must be distinct');
      endpoints.add(endpoint);
      routes.set(tenantId, value);
    }
    return routes;
  }

  private getQueue(tenantId: string): Queue | null {
    const redisUrl = this.routes === null ? process.env.REDIS_URL?.trim() : this.routes.get(tenantId);
    if (!redisUrl) return null;
    const key = this.routes === null ? '' : tenantId;
    const existing = this.queues.get(key);
    if (existing) return existing.queue;
    const connection = new IORedis(redisUrl, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: true });
    const queue = new Queue(CLOUD_RUN_QUEUE_NAME, { connection });
    this.queues.set(key, { queue, connection });
    return queue;
  }

  async enqueue(payload: CloudRunEnqueuePayload): Promise<void> {
    const queue = this.getQueue(payload.tenantId);
    if (!queue) return;
    await queue.waitUntilReady();
    await queue.add('dispatch', payload, {
      jobId: payload.runId,
      priority: payload.priority,
      removeOnComplete: true,
      removeOnFail: false,
    });
    this.logger.debug(`bullmq enqueue runId="${payload.runId}" tenantId="${payload.tenantId}" revisionId="${payload.deploymentRevisionId}"`);
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all(
      [...this.queues.values()].map(async ({ queue, connection }) => {
        try {
          await queue.close();
        } finally {
          connection.disconnect();
        }
      }),
    );
  }
}
