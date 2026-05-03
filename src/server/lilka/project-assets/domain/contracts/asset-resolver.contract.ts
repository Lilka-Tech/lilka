import type { AssetType } from '../entities/project-asset.entity';

export abstract class AssetResolverContract {
  abstract resolveAsset(assetType: AssetType, assetId: string): Promise<{ exists: boolean; name: string } | null>;
}
