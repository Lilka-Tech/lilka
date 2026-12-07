import { randomUUID } from 'node:crypto';
import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SecretVaultPort } from '@/server/api/shared/secrets/secret-vault.service';
import { CallbackService, type RunCallbackPayload } from './callback.service';
import { CloudRedactionService } from './redaction.service';

type CallbackClaim = {
  id: string;
  tenantId: string;
  runId: string;
  endpointId: string;
  targetUrl: string;
  attempts: number;
  secretRef: string;
  allowedDomains: string[];
  runStatus: string;
  outcome: Record<string, unknown> | null;
  correlationId: string;
};

@Injectable()
export class CallbackWorkerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(CallbackWorkerService.name);
  private readonly workerId = `api-callback-${randomUUID()}`;
  private stopping = false;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly dataSource: DataSource,
    private readonly callbacks: CallbackService,
    private readonly vault: SecretVaultPort,
    private readonly redaction: CloudRedactionService,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.CLOUD_BACKGROUND_JOBS_ENABLED === 'false') return;
    // The callback queue uses PostgreSQL locking, JSON and interval syntax. The
    // local SQLite database exists for desktop development, where cloud workers
    // have no remote runs to consume.
    if (this.dataSource.options.type !== 'postgres') return;
    this.schedule(0);
  }

  onApplicationShutdown(): void {
    this.stopping = true;
    if (this.timer) clearTimeout(this.timer);
  }

  async tick(): Promise<boolean> {
    await this.materializeTerminalCallbacks();
    const claim = await this.claim();
    if (!claim) return false;
    try {
      const secret = await this.vault.get(claim.secretRef);
      const response = await this.callbacks.deliver(claim.targetUrl, claim.allowedDomains, secret, this.payload(claim));
      if (!response.ok) throw Object.assign(new Error(`Callback returned HTTP ${response.status}`), { statusCode: response.status });
      await this.dataSource.query(
        `UPDATE cloud_callback_delivery SET status = 'delivered', "deliveredAt" = now(), "lastStatusCode" = $1,
          "leaseOwner" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = now() WHERE id = $2 AND "leaseOwner" = $3`,
        [response.status, claim.id, this.workerId],
      );
    } catch (error) {
      await this.fail(claim, error);
    }
    return true;
  }

  private async materializeTerminalCallbacks(): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO cloud_callback_delivery (id, "tenantId", "runId", "endpointId", "targetUrl", status, attempts, "availableAt")
       SELECT gen_random_uuid(), r."tenantId", r.id, e.id, e.callback->>'url', 'pending', 0, now()
         FROM cloud_run r
         JOIN cloud_webhook_delivery d ON d.id::text = r.trigger->>'sourceId'
         JOIN cloud_webhook_endpoint e ON e.id = d."endpointId"
        WHERE r.status IN ('succeeded','failed','cancelled','timed_out') AND e.callback IS NOT NULL AND e.callback->>'url' IS NOT NULL
       ON CONFLICT ("runId", "targetUrl") DO NOTHING`,
    );
  }

  private async claim(): Promise<CallbackClaim | null> {
    return this.dataSource.transaction(async (manager) => {
      await manager.query(
        `UPDATE cloud_callback_delivery SET status = 'pending', "leaseOwner" = NULL, "leaseExpiresAt" = NULL
          WHERE status = 'processing' AND "leaseExpiresAt" <= now()`,
      );
      const rows = (await manager.query(
        `SELECT c.id, c."tenantId", c."runId", c."endpointId", c."targetUrl", c.attempts,
                e.callback->>'secretRef' AS "secretRef", e.callback->'allowedDomains' AS "allowedDomains",
                r.status AS "runStatus", r.outcome, COALESCE(r.trigger->>'correlationId', r.id::text) AS "correlationId"
           FROM cloud_callback_delivery c
           JOIN cloud_webhook_endpoint e ON e.id = c."endpointId"
           JOIN cloud_run r ON r.id = c."runId"
          WHERE c.status = 'pending' AND c."availableAt" <= now()
          ORDER BY c."availableAt" ASC FOR UPDATE OF c SKIP LOCKED LIMIT 1`,
      )) as CallbackClaim[];
      const claim = rows[0];
      if (!claim) return null;
      await manager.query(
        `UPDATE cloud_callback_delivery SET status = 'processing', attempts = attempts + 1, "leaseOwner" = $1,
          "leaseExpiresAt" = now() + interval '30 seconds', "updatedAt" = now() WHERE id = $2`,
        [this.workerId, claim.id],
      );
      claim.attempts = Number(claim.attempts) + 1;
      claim.allowedDomains = Array.isArray(claim.allowedDomains) ? claim.allowedDomains.map(String) : [];
      return claim;
    });
  }

  private payload(claim: CallbackClaim): RunCallbackPayload {
    const status = claim.runStatus === 'succeeded' ? 'completed' : claim.runStatus === 'cancelled' ? 'cancelled' : 'failed';
    return {
      version: 1,
      runId: claim.runId,
      deliveryId: claim.id,
      status,
      correlationId: claim.correlationId,
      result: claim.outcome ? this.redaction.sanitize(claim.outcome) : undefined,
    };
  }

  private async fail(claim: CallbackClaim, error: unknown): Promise<void> {
    const maxAttempts = Number(process.env.CLOUD_CALLBACK_MAX_ATTEMPTS ?? 8);
    const terminal = claim.attempts >= maxAttempts;
    const errorCode = error instanceof Error ? error.name : 'CALLBACK_ERROR';
    const statusCode = typeof error === 'object' && error !== null && 'statusCode' in error ? Number(error.statusCode) : null;
    await this.dataSource.transaction(async (manager) => {
      await manager.query(
        `UPDATE cloud_callback_delivery SET status = $1, "availableAt" = now() + ($2 * interval '1 second'),
          "lastStatusCode" = $3, "lastErrorCode" = $4, "leaseOwner" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = now()
          WHERE id = $5 AND "leaseOwner" = $6`,
        [terminal ? 'dead_lettered' : 'pending', Math.min(3600, 2 ** claim.attempts), statusCode, errorCode, claim.id, this.workerId],
      );
      if (terminal)
        await manager.query(
          `INSERT INTO cloud_dead_letter (id, "tenantId", stage, "sourceId", "reasonCode", envelope, status, "replayCount", "createdAt")
           VALUES (gen_random_uuid(), $1, 'callback', $2, $3, $4, 'pending', 0, now()) ON CONFLICT (stage, "sourceId") DO NOTHING`,
          [claim.tenantId, claim.id, errorCode, JSON.stringify({ runId: claim.runId, targetUrl: claim.targetUrl, attempts: claim.attempts })],
        );
    });
  }

  private schedule(delay: number): void {
    this.timer = setTimeout(async () => {
      if (this.stopping) return;
      try {
        const worked = await this.tick();
        this.schedule(worked ? 0 : Number(process.env.CLOUD_BACKGROUND_POLL_MS ?? 1_000));
      } catch (error) {
        this.logger.error(error instanceof Error ? error.message : String(error));
        this.schedule(Number(process.env.CLOUD_BACKGROUND_POLL_MS ?? 1_000));
      }
    }, delay);
    this.timer.unref?.();
  }
}
