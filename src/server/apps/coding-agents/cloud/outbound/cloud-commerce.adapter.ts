import { Injectable } from '@nestjs/common';
import { QuotaService } from '@/server/api/billing/domain/services/quota.service';
import { CloudQuotaReservationContract } from '../domain/contracts/cloud-commerce.contract';

@Injectable()
export class CloudQuotaReservationAdapter implements CloudQuotaReservationContract {
  constructor(private readonly quota: QuotaService) {}

  async reserveCloudRun(tenantId: string, idempotencyKey: string): Promise<void> {
    await this.quota.reserveCloudRun(tenantId, idempotencyKey);
  }

  releaseCloudRun(idempotencyKey: string): Promise<void> {
    return this.quota.releaseCloudRun(idempotencyKey);
  }
}
