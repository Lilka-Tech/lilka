import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { type CloudProjectAuditEvent, CloudProjectAuditPort } from '../domain/use-cases/cloud-project-audit.port';

/**
 * Persists sharing operations on the shared `cloud_audit_event` table (CLOUD-14), reusing the
 * existing insert shape from the control-plane service.
 */
@Injectable()
export class CloudProjectAuditAdapter extends CloudProjectAuditPort {
  constructor(private readonly dataSource: DataSource) {
    super();
  }

  async record(event: CloudProjectAuditEvent): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO cloud_audit_event (id, "tenantId", "correlationId", action, "actorId", details, "createdAt")
       VALUES (gen_random_uuid(), $1, gen_random_uuid(), $2, $3, $4, now())`,
      [event.tenantId, event.action, event.actorId, JSON.stringify({ projectId: event.projectId, ...event.details })],
    );
  }
}
