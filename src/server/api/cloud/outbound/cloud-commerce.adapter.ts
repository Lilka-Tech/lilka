import { Injectable } from '@nestjs/common';
import { QuotaService } from '../../billing/domain/services/quota.service';
import { MarketplaceService } from '../../marketplace/domain/services/marketplace.service';
import { type CloudArtifactAccessRequest, CloudMarketplaceAccessContract, CloudQuotaReservationContract } from '../domain/contracts/cloud-commerce.contract';

@Injectable()
export class CloudMarketplaceAccessAdapter implements CloudMarketplaceAccessContract {
  constructor(private readonly marketplace: MarketplaceService) {}

  requireArtifactAccess(tenantId: string, artifact: CloudArtifactAccessRequest): Promise<boolean> {
    return this.marketplace.requireArtifactAccess(tenantId, artifact);
  }
}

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
