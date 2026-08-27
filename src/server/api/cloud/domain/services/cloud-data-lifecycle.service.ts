import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { LocalCloudArtifactStore } from '../../outbound/local-cloud-artifact.store';
import { SecretVaultPort } from './secret-vault.service';

export type TenantCloudExport = Record<string, unknown[]>;

@Injectable()
export class CloudDataLifecycleService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly vault: SecretVaultPort,
  ) {}

  async exportTenant(tenantId: string): Promise<TenantCloudExport> {
    return this.dataSource.transaction('REPEATABLE READ', async (manager) => ({
      tenant: await manager.query(`SELECT id,slug,name,type,status,"createdAt","updatedAt" FROM api_tenant WHERE id=$1`, [tenantId]),
      members: await manager.query(`SELECT "userId",role,"joinedAt" FROM api_tenant_member WHERE "tenantId"=$1`, [tenantId]),
      deployments: await manager.query(`SELECT id,name,status,"activeRevisionId","createdAt","updatedAt" FROM cloud_deployment WHERE "tenantId"=$1`, [
        tenantId,
      ]),
      revisions: await manager.query(
        `SELECT id,"deploymentId",revision,"artifactDigest","targetKind",policy,bindings,"createdAt" FROM cloud_deployment_revision WHERE "tenantId"=$1`,
        [tenantId],
      ),
      webhooks: await manager.query(
        `SELECT id,"publicId","deploymentRevisionId",provider,status,mapping,schema,
          CASE WHEN callback IS NULL THEN NULL ELSE jsonb_build_object('url',callback->>'url','allowedDomains',callback->'allowedDomains') END callback,
          "retentionDays","createdAt","updatedAt" FROM cloud_webhook_endpoint WHERE "tenantId"=$1`,
        [tenantId],
      ),
      runs: await manager.query(
        `SELECT id,"deploymentId","deploymentRevisionId","artifactDigest",status,trigger,outcome,"createdAt","terminalAt" FROM cloud_run WHERE "tenantId"=$1`,
        [tenantId],
      ),
      events: await manager.query(`SELECT e.* FROM cloud_run_event e JOIN cloud_run r ON r.id=e."runId" WHERE r."tenantId"=$1 ORDER BY e."runId",e.sequence`, [
        tenantId,
      ]),
      artifacts: await manager.query(
        `SELECT id,"runId",name,"objectKey",checksum,size,"mimeType",status,"expiresAt" FROM cloud_run_artifact WHERE "tenantId"=$1`,
        [tenantId],
      ),
      usage: await manager.query(`SELECT id,"runId",metric,quantity,"costCents","occurredAt",metadata FROM billing_usage_event WHERE "tenantId"=$1`, [
        tenantId,
      ]),
      purchases: await manager.query(
        `SELECT id,"listingVersionId","orderId",status,reason,"grantedAt","revokedAt" FROM marketplace_purchase_entitlement WHERE "buyerTenantId"=$1`,
        [tenantId],
      ),
      audit: await manager.query(
        `SELECT id,"correlationId",action,"actorId",details,"createdAt" FROM cloud_audit_event WHERE "tenantId"=$1 ORDER BY "createdAt"`,
        [tenantId],
      ),
    }));
  }

  async requestDeletion(tenantId: string, actorId: string, confirmation: string): Promise<{ id: string; status: string; scheduledAt: Date }> {
    if (confirmation !== tenantId) throw new ConflictException('Tenant id confirmation does not match');
    const holds = await this.dataSource.query(
      `SELECT id FROM cloud_legal_hold WHERE "tenantId"=$1 AND "liftedAt" IS NULL AND ("expiresAt" IS NULL OR "expiresAt">now()) LIMIT 1`,
      [tenantId],
    );
    if (rowsOf(holds).length) throw new ConflictException('Tenant data is under legal hold');
    const id = randomUUID();
    const graceDays = Number(process.env.CLOUD_DELETION_GRACE_DAYS ?? 7);
    const result = await this.dataSource.query(
      `INSERT INTO cloud_data_deletion_request (id,"tenantId","requestedBy",status,"scheduledAt")
       VALUES ($1,$2,$3,'pending',now()+($4*interval '1 day')) ON CONFLICT ("tenantId") WHERE status IN ('pending','processing') DO NOTHING
       RETURNING id,status,"scheduledAt"`,
      [id, tenantId, actorId, graceDays],
    );
    const row = rowsOf<{ id: string; status: string; scheduledAt: Date }>(result)[0];
    if (!row) throw new ConflictException('A deletion request already exists');
    return row;
  }

  async cancelDeletion(tenantId: string, requestId: string): Promise<void> {
    const result = await this.dataSource.query(
      `UPDATE cloud_data_deletion_request SET status='cancelled' WHERE id=$1 AND "tenantId"=$2 AND status='pending' RETURNING id`,
      [requestId, tenantId],
    );
    if (!rowsOf(result).length) throw new NotFoundException('Pending deletion request not found');
  }

  async processDueDeletion(): Promise<boolean> {
    const request = await this.dataSource.transaction(async (manager) => {
      const result = await manager.query(
        `UPDATE cloud_data_deletion_request SET status='processing'
          WHERE id=(SELECT id FROM cloud_data_deletion_request WHERE status='pending' AND "scheduledAt"<=now()
            ORDER BY "scheduledAt" FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id,"tenantId"`,
      );
      return rowsOf<{ id: string; tenantId: string }>(result)[0] ?? null;
    });
    if (!request) return false;
    try {
      const holds = rowsOf(
        await this.dataSource.query(
          `SELECT id FROM cloud_legal_hold WHERE "tenantId"=$1 AND "liftedAt" IS NULL AND ("expiresAt" IS NULL OR "expiresAt">now()) LIMIT 1`,
          [request.tenantId],
        ),
      );
      if (holds.length) throw Object.assign(new Error('Tenant data is under legal hold'), { code: 'LEGAL_HOLD' });
      const artifacts = rowsOf<{ objectKey: string }>(
        await this.dataSource.query(`SELECT "objectKey" FROM cloud_run_artifact WHERE "tenantId"=$1`, [request.tenantId]),
      );
      const secretRefs = rowsOf<{ vaultRef: string }>(
        await this.dataSource.query(`SELECT "vaultRef" FROM cloud_secret_metadata WHERE "tenantId"=$1`, [request.tenantId]),
      );
      if (artifacts.length) {
        const root = process.env.CLOUD_ARTIFACT_PATH;
        const encodedKey = process.env.CLOUD_ARTIFACT_SIGNING_KEY;
        if (!root || !encodedKey) throw Object.assign(new Error('Artifact store is not configured for deletion'), { code: 'ARTIFACT_STORE_UNCONFIGURED' });
        const store = new LocalCloudArtifactStore(root, Buffer.from(encodedKey, 'base64'));
        for (const artifact of artifacts) await store.delete(artifact.objectKey, request.tenantId);
      }
      for (const secret of secretRefs) await this.vault.delete(secret.vaultRef);
      const report = await this.dataSource.transaction(async (manager) => {
        const counts = {
          callbacks: rowCount(await manager.query(`DELETE FROM cloud_callback_delivery WHERE "tenantId"=$1 RETURNING id`, [request.tenantId])),
          deliveries: rowCount(await manager.query(`DELETE FROM cloud_webhook_delivery WHERE "tenantId"=$1 RETURNING id`, [request.tenantId])),
          secrets: rowCount(await manager.query(`DELETE FROM cloud_secret_binding WHERE "tenantId"=$1 RETURNING id`, [request.tenantId])),
          runs: rowCount(await manager.query(`DELETE FROM cloud_run WHERE "tenantId"=$1 RETURNING id`, [request.tenantId])),
          webhooks: rowCount(await manager.query(`DELETE FROM cloud_webhook_endpoint WHERE "tenantId"=$1 RETURNING id`, [request.tenantId])),
        };
        await manager.query(`DELETE FROM cloud_secret_metadata WHERE "tenantId"=$1`, [request.tenantId]);
        await manager.query(`UPDATE cloud_deployment SET "activeRevisionId"=NULL WHERE "tenantId"=$1`, [request.tenantId]);
        await manager.query(`DELETE FROM cloud_deployment WHERE "tenantId"=$1`, [request.tenantId]);
        await manager.query(`UPDATE api_tenant SET status='deleted', "updatedAt"=now() WHERE id=$1`, [request.tenantId]);
        await manager.query(`UPDATE cloud_data_deletion_request SET status='completed', "completedAt"=now(), report=$1 WHERE id=$2`, [
          JSON.stringify({
            ...counts,
            artifactBlobs: artifacts.length,
            vaultSecrets: secretRefs.length,
            preserved: ['billing_usage_event', 'marketplace_ledger_entry', 'cloud_audit_event'],
          }),
          request.id,
        ]);
        return counts;
      });
      return Boolean(report);
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : 'DELETION_FAILED';
      await this.dataSource.query(`UPDATE cloud_data_deletion_request SET status='failed', "failureCode"=$1 WHERE id=$2`, [code, request.id]);
      return true;
    }
  }
}

function rowsOf<T = unknown>(result: unknown): T[] {
  if (!Array.isArray(result)) return [];
  return Array.isArray(result[0]) ? (result[0] as T[]) : (result as T[]);
}

function rowCount(result: unknown): number {
  return rowsOf(result).length;
}
