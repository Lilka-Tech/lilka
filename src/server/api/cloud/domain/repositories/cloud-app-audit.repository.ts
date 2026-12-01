export interface CloudAppAuditEntry {
  id: string;
  revisionId: string | null;
  runId: string | null;
  actorId: string | null;
  action: string;
  occurredAt: Date;
}

export abstract class CloudAppAuditRepository {
  abstract list(tenantId: string, appId: string, limit: number, revisionId?: string): Promise<CloudAppAuditEntry[]>;
}
