import { Injectable } from '@nestjs/common';
import { CloudStorageLedgerContract } from '../contracts/cloud-storage-ledger.contract';
import { ProjectStorageMeteringPort } from './cloud-project-file.service';

/**
 * Measures managed-storage usage and records it on the shared usage ledger as `storage_byte_hours`
 * (CLOUD-03/18). Mirrors CloudRunBillingService: Math.floor, skip quantity <= 0. Metering never
 * blocks the write; a zero/negative sample is simply not recorded.
 */
@Injectable()
export class ProjectStorageMeteringService extends ProjectStorageMeteringPort {
  constructor(private readonly ledger: CloudStorageLedgerContract) {
    super();
  }

  async recordStorageDelta(tenantId: string, projectId: string, byteHours: number, occurredAt: Date): Promise<void> {
    const quantity = Math.floor(byteHours);
    if (!Number.isSafeInteger(quantity) || quantity <= 0) return;
    const period = `${occurredAt.getUTCFullYear()}-${occurredAt.getUTCMonth() + 1}`;
    await this.ledger.record({
      idempotencyKey: `storage:${projectId}:${period}:${occurredAt.getTime()}`,
      tenantId,
      metric: 'storage_byte_hours',
      quantity,
      costCents: 0,
      occurredAt,
      metadata: { projectId, source: 'project-storage-metering' },
    });
  }
}
