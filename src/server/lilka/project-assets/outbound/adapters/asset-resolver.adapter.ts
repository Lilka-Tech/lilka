import { Injectable } from '@nestjs/common';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import type { AssetType } from '../../domain/entities/project-asset.entity';
import { AssetResolverContract } from '../../domain/contracts/asset-resolver.contract';

@Injectable()
export class AssetResolverAdapter implements AssetResolverContract {
  constructor(
    private readonly agentRepository: AgentRepository,
    private readonly agencyRepository: AgencyRepository,
  ) {}

  async resolveAsset(assetType: AssetType, assetId: string): Promise<{ exists: boolean; name: string } | null> {
    switch (assetType) {
      case 'agent':
        return this.resolveAgent(assetId);
      case 'agency':
        return this.resolveAgency(assetId);
      default:
        return null; // Other types not yet supported (Phase 2)
    }
  }

  private async resolveAgent(assetId: string): Promise<{ exists: boolean; name: string } | null> {
    const agent = await this.agentRepository.findByIdBare(assetId);
    if (!agent) {
      return { exists: false, name: '' };
    }
    return { exists: true, name: agent.name };
  }

  private async resolveAgency(assetId: string): Promise<{ exists: boolean; name: string } | null> {
    const agency = await this.agencyRepository.findByIdBare(assetId);
    if (!agency) {
      return { exists: false, name: '' };
    }
    return { exists: true, name: agency.name };
  }
}
