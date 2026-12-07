import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { type CloudAppAuditEntry, CloudAppAuditRepository } from '../domain/repositories/cloud-app-audit.repository';

@Injectable()
export class TypeOrmCloudAppAuditRepository extends CloudAppAuditRepository {
  constructor(private readonly data: DataSource) {
    super();
  }

  async list(tenantId: string, appId: string, limit: number, revisionId?: string): Promise<CloudAppAuditEntry[]> {
    return this.data.query(
      `SELECT * FROM (
         SELECT e.id, e.details->>'revisionId' AS "revisionId", e.details->>'runId' AS "runId",
                e."actorId", e.action, e."createdAt" AS "occurredAt"
           FROM cloud_audit_event e
          WHERE e."tenantId"=$1 AND e.details->>'appId'=$2::uuid::text
            AND e.action IN ('cloud_app.policy_updated','cloud_app.revision_published','cloud_app.revision_approved',
                             'cloud_app.revision_activated','cloud_app.run_queued')
            AND ($3::uuid IS NULL OR e.details->>'revisionId'=$3::uuid::text)
         UNION ALL
         SELECT e.id, ar."revisionId"::text, ar."runId"::text,
                COALESCE(e.payload->>'runnerId', a."leaseOwner") AS "actorId",
                'cloud_run.' || e.type AS action, e."occurredAt"
           FROM cloud_app_run ar
           JOIN cloud_run r ON r.id=ar."runId" AND r."tenantId"=ar."tenantId"
           JOIN cloud_run_event e ON e."runId"=r.id
           LEFT JOIN LATERAL (
             SELECT x."leaseOwner" FROM cloud_run_attempt x
              WHERE x."runId"=r.id AND x."startedAt" <= e."occurredAt"
              ORDER BY x.number DESC LIMIT 1
           ) a ON true
          WHERE ar."tenantId"=$1 AND ar."appId"=$2 AND ($3::uuid IS NULL OR ar."revisionId"=$3)
       ) entries ORDER BY "occurredAt" DESC,id DESC LIMIT $4`,
      [tenantId, appId, revisionId ?? null, limit],
    );
  }
}
