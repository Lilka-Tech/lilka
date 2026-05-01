import type { ImportLocalAppearanceExtensionInputType, ImportLocalAppearanceExtensionResult, ImportMarketplaceArtifactResult } from '../dtos/appearance.dto';

export abstract class AppearanceArtifactImporterContract {
  abstract importMarketplaceArtifact(artifact: unknown, sourceListingId?: string | null): Promise<ImportMarketplaceArtifactResult>;
  abstract importLocalAppearanceExtension(input: ImportLocalAppearanceExtensionInputType): Promise<ImportLocalAppearanceExtensionResult>;
}
