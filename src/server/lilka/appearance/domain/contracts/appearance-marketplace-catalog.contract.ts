import type { MarketplaceAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';
import type { AppearanceMarketplaceInstallCandidate, ListAppearanceMarketplaceExtensionsQuery } from '../dtos/appearance.dto';

export abstract class AppearanceMarketplaceCatalogContract {
  abstract listAppearanceExtensions(input?: ListAppearanceMarketplaceExtensionsQuery): Promise<MarketplaceAppearanceExtension[]>;
  abstract findInstallCandidate(id: string): Promise<AppearanceMarketplaceInstallCandidate | null>;
}
