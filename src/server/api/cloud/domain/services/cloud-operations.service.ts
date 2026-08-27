import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { CloudDeadLetterEntity } from '../entities/operations.entity';

@Injectable()
export class CloudOperationsService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(CloudDeadLetterEntity) private readonly deadLetters: Repository<CloudDeadLetterEntity>,
  ) {}

  listDeadLetters(tenantId: string): Promise<CloudDeadLetterEntity[]> {
    return this.deadLetters.find({ where: { tenantId }, order: { createdAt: 'DESC' }, take: 200 });
  }

  async replayDeadLetter(tenantId: string, id: string): Promise<CloudDeadLetterEntity> {
    const item = await this.deadLetters.findOneBy({ id, tenantId });
    if (!item) throw new NotFoundException('Dead letter not found');
    if (item.status === 'discarded') throw new BadRequestException('Discarded dead letters cannot be replayed');
    if (item.stage !== 'callback') throw new BadRequestException(`Replay is not supported for stage ${item.stage}`);
    await this.dataSource.transaction(async (manager) => {
      await manager.query(`UPDATE cloud_dead_letter SET status = 'replayed', "replayCount" = "replayCount" + 1 WHERE id = $1 AND "tenantId" = $2`, [
        id,
        tenantId,
      ]);
      await manager.query(
        `UPDATE cloud_callback_delivery SET status = 'pending', attempts = 0, "availableAt" = now(), "lastErrorCode" = NULL,
          "lastStatusCode" = NULL, "leaseOwner" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = now()
          WHERE id = $1 AND "tenantId" = $2 AND status = 'dead_lettered'`,
        [item.sourceId, tenantId],
      );
    });
    return this.deadLetters.findOneByOrFail({ id, tenantId });
  }

  async discardDeadLetter(tenantId: string, id: string, reason: string): Promise<CloudDeadLetterEntity> {
    if (!reason.trim()) throw new BadRequestException('Disposition reason is required');
    const item = await this.deadLetters.findOneBy({ id, tenantId });
    if (!item) throw new NotFoundException('Dead letter not found');
    item.status = 'discarded';
    item.dispositionReason = reason.trim();
    return this.deadLetters.save(item);
  }

  async runMaintenance(): Promise<{ expiredReservations: number; redactedDeliveries: number; deadLetteredOutbox: number }> {
    const expired = await this.dataSource.query(
      `UPDATE billing_quota_reservation SET status = 'expired', "releasedAt" = now() WHERE status = 'active' AND "expiresAt" <= now() RETURNING id`,
    );
    const redacted = await this.dataSource.query(
      `UPDATE cloud_webhook_delivery d SET payload = '{}'::jsonb, "canonicalInput" = NULL, "updatedAt" = now()
        FROM cloud_webhook_endpoint e WHERE e.id = d."endpointId" AND d.payload <> '{}'::jsonb
          AND d."createdAt" < now() - (e."retentionDays" * interval '1 day') RETURNING d.id`,
    );
    const poisoned = await this.dataSource.transaction(async (manager) => {
      const rows = (await manager.query(
        `UPDATE cloud_run_outbox SET "deadLetteredAt" = now() WHERE "deadLetteredAt" IS NULL AND attempts >= $1 RETURNING id, "tenantId", "runId"`,
        [Number(process.env.CLOUD_OUTBOX_MAX_ATTEMPTS ?? 8)],
      )) as Array<{ id: string; tenantId: string; runId: string }>;
      for (const row of rows)
        await manager.query(
          `INSERT INTO cloud_dead_letter (id, "tenantId", stage, "sourceId", "reasonCode", envelope, status, "replayCount", "createdAt")
           VALUES (gen_random_uuid(), $1, 'run_outbox', $2, 'MAX_ATTEMPTS', $3, 'pending', 0, now()) ON CONFLICT (stage, "sourceId") DO NOTHING`,
          [row.tenantId, row.id, JSON.stringify({ runId: row.runId })],
        );
      return rows;
    });
    return { expiredReservations: rowCount(expired), redactedDeliveries: rowCount(redacted), deadLetteredOutbox: poisoned.length };
  }
}

function rowCount(result: unknown): number {
  return Array.isArray(result) ? (Array.isArray(result[0]) ? result[0].length : result.length) : 0;
}
