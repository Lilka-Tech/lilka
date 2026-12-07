import { Injectable } from '@nestjs/common';
import { CloudRunBullmqProducer } from '@/server/apps/coding-agents/cloud-tasks/outbound/cloud-run-bullmq.producer';
import { CloudRunQueuePort } from '../domain/cloud-ports';

@Injectable()
export class BullmqCloudRunQueueAdapter extends CloudRunQueuePort {
  constructor(private readonly bullmq: CloudRunBullmqProducer) {
    super();
  }

  async enqueue(payload: Parameters<CloudRunBullmqProducer['enqueue']>[0]): Promise<void> {
    await this.bullmq.enqueue(payload);
  }
}
