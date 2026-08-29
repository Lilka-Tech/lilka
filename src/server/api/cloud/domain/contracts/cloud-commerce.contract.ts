export interface CloudArtifactAccessRequest {
  ref: string;
  version: string | null;
  digest?: string;
}

export abstract class CloudMarketplaceAccessContract {
  abstract requireArtifactAccess(tenantId: string, artifact: CloudArtifactAccessRequest): Promise<boolean>;
}

export abstract class CloudQuotaReservationContract {
  abstract reserveCloudRun(tenantId: string, idempotencyKey: string): Promise<void>;
  abstract releaseCloudRun(idempotencyKey: string): Promise<void>;
}
