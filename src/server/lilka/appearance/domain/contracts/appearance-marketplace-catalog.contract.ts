import type { InstalledAppearanceExtension, MarketplaceAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';

export interface AppearanceMarketplaceInstallCandidate {
  extension: MarketplaceAppearanceExtension;
  installedExtension?: InstalledAppearanceExtension;
  warnings?: string[];
}

export abstract class AppearanceMarketplaceCatalogContract {
  abstract listAppearanceExtensions(): Promise<MarketplaceAppearanceExtension[]>;
  abstract findInstallCandidate(id: string): Promise<AppearanceMarketplaceInstallCandidate | null>;
}
