import { Injectable } from '@nestjs/common';
import { type ModelTier, type UserAgentsConfig } from '@/server/shared/dotagents/dotagents-user-config.schema';
import { UserConfigFileService } from './user-config-file.service';

export interface ResolvedModelTier {
  tier: ModelTier;
  /** Tier actually used after falling back to `default`. */
  effectiveTier: ModelTier;
  reference: string;
  providerId: string;
  modelName: string;
}

const TIER_ORDER: ModelTier[] = ['system1', 'reasoning', 'default'];

/**
 * Resolves the portable model tiers (`default`, `system1`, `reasoning`) from
 * `~/.agents/config.yaml`. Missing tiers fall back to `default`; a missing
 * `default` means no model is configured.
 */
@Injectable()
export class ModelTierResolverService {
  constructor(private readonly userConfig: UserConfigFileService) {}

  async resolve(tier: ModelTier): Promise<ResolvedModelTier | null> {
    return resolveTier(tier, await this.userConfig.read());
  }

  async resolveAll(): Promise<ResolvedModelTier[]> {
    const config = await this.userConfig.read();
    return TIER_ORDER.map((tier) => resolveTier(tier, config)).filter((entry): entry is ResolvedModelTier => Boolean(entry));
  }
}

export function resolveTier(tier: ModelTier, config: UserAgentsConfig): ResolvedModelTier | null {
  const reference = config.tiers[tier] ?? config.tiers.default;
  if (!reference) return null;
  const [providerId, ...rest] = reference.split('/');
  const modelName = rest.join('/');
  if (!providerId || !modelName) return null;
  return {
    tier,
    effectiveTier: config.tiers[tier] ? tier : 'default',
    reference,
    providerId,
    modelName,
  };
}
