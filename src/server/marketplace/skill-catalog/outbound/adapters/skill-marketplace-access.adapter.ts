import { Injectable } from '@nestjs/common';
import { MarketplaceService } from '@/server/marketplace/marketplace/domain/services/marketplace.service';
import { SkillMarketplaceAccessContract } from '../../domain/contracts/skill-marketplace-access.contract';

@Injectable()
export class SkillMarketplaceAccessAdapter implements SkillMarketplaceAccessContract {
  constructor(private readonly marketplace: MarketplaceService) {}

  requireArtifactAccess(tenantId: string, artifact: { ref: string; version: string | null }): Promise<boolean> {
    return this.marketplace.requireArtifactAccess(tenantId, artifact);
  }
}
