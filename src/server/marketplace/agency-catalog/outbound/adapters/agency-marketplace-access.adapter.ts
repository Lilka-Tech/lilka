import { Injectable } from '@nestjs/common';
import { MarketplaceService } from '@/server/marketplace/marketplace/domain/services/marketplace.service';
import { AgencyMarketplaceAccessContract } from '../../domain/contracts/agency-marketplace-access.contract';

@Injectable()
export class AgencyMarketplaceAccessAdapter implements AgencyMarketplaceAccessContract {
  constructor(private readonly marketplace: MarketplaceService) {}

  requireArtifactAccess(tenantId: string, artifact: { ref: string; version: string | null }): Promise<boolean> {
    return this.marketplace.requireArtifactAccess(tenantId, artifact);
  }
}
