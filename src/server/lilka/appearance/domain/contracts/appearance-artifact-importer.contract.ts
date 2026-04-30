import type { InstalledAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';
import type { ImportLocalAppearanceExtensionInputType } from '../dtos/appearance.dto';

export interface ImportMarketplaceArtifactResult {
  type: 'theme' | 'iconTheme';
  id: string;
  warnings: string[];
}

export interface ImportLocalAppearanceExtensionResult {
  extension: InstalledAppearanceExtension;
  warnings: string[];
}

export abstract class AppearanceArtifactImporterContract {
  abstract importMarketplaceArtifact(artifact: unknown, sourceListingId?: string | null): Promise<ImportMarketplaceArtifactResult>;
  abstract importLocalAppearanceExtension(input: ImportLocalAppearanceExtensionInputType): Promise<ImportLocalAppearanceExtensionResult>;
}
