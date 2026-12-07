export interface CloudProjectAuditEvent {
  tenantId: string;
  projectId: string;
  actorId: string;
  action: string;
  details?: Record<string, unknown>;
}

/**
 * Records a `cloud_audit_event` for a sharing operation (publish/invite/push/conflict/downgrade/
 * delete — CLOUD-14). Kept as a port so the thin use-cases stay testable; the TypeORM/DataSource
 * implementation and wiring live in the module task.
 */
export abstract class CloudProjectAuditPort {
  abstract record(event: CloudProjectAuditEvent): Promise<void>;
}
