import { Injectable, Logger } from '@nestjs/common';

type EnqueuePayload = {
  runId: string;
  tenantId: string;
  deploymentRevisionId: string;
  priority: number;
};

/**
 * Optional BullMQ dispatch layer. When REDIS_URL is unset, enqueue is a no-op and Postgres outbox remains SoT.
 */
@Injectable()
export class CloudRunBullmqProducer {
  private readonly logger = new Logger(CloudRunBullmqProducer.name);
  private readonly enabled = Boolean(process.env.REDIS_URL?.trim());

  async enqueue(payload: EnqueuePayload): Promise<void> {
    if (!this.enabled) return;
    this.logger.debug(`bullmq enqueue runId="${payload.runId}" tenantId="${payload.tenantId}" (scaffold — wire Queue when Redis is provisioned)`);
  }
}
