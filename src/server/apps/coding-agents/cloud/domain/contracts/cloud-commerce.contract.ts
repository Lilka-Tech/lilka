export abstract class CloudQuotaReservationContract {
  abstract reserveCloudRun(tenantId: string, idempotencyKey: string): Promise<void>;
  abstract releaseCloudRun(idempotencyKey: string): Promise<void>;
}
