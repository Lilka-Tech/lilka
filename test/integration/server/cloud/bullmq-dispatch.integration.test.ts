import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { Queue, Worker } from 'bullmq';
import { CLOUD_RUN_QUEUE_NAME } from '@/server/apps/coding-agents/cloud-tasks/outbound/cloud-run-bullmq.producer';

it.skipIf(!process.env.TEST_REDIS_URL)(
  'real BullMQ dispatch accepts canonical queue and UUID job ids',
  async () => {
    const url = new URL(process.env.TEST_REDIS_URL!);
    const connection = {
      host: url.hostname,
      port: Number(url.port || 6379),
      password: url.password || undefined,
      maxRetriesPerRequest: null,
    };
    const prefix = `fixture-${randomUUID()}`;
    const runId = randomUUID();
    let resolveProcessed!: (value: string) => void;
    const processed = new Promise<string>((resolve) => {
      resolveProcessed = resolve;
    });
    const queue = new Queue(CLOUD_RUN_QUEUE_NAME, { connection, prefix });
    const worker = new Worker(
      CLOUD_RUN_QUEUE_NAME,
      async (job) => {
        resolveProcessed(job.id!);
      },
      { connection, prefix },
    );
    try {
      await worker.waitUntilReady();
      await queue.add('dispatch', { runId }, { jobId: runId, removeOnComplete: true });
      expect(await Promise.race([processed, new Promise((_, reject) => setTimeout(() => reject(new Error('Redis dispatch timeout')), 10000))])).toBe(runId);
      await expect(queue.add('dispatch', {}, { jobId: 'invalid:colon' })).rejects.toThrow('Custom Id cannot contain :');
    } finally {
      await worker.close();
      await queue.obliterate({ force: true });
      await queue.close();
    }
  },
  15000,
);
