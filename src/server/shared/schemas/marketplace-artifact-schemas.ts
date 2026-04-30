import { z } from 'zod';
import { AppearanceIconThemeArtifactSchema, AppearanceThemeArtifactSchema } from './appearance-schemas';
import { LilkaPackageSchema } from './package-schemas';

export const MarketplaceListingTypeSchema = z.enum(['agency', 'agent', 'skill', 'theme', 'iconTheme']);
export const MarketplaceArtifactSchema = z.union([LilkaPackageSchema, AppearanceThemeArtifactSchema, AppearanceIconThemeArtifactSchema]);

export type MarketplaceListingType = z.infer<typeof MarketplaceListingTypeSchema>;
export type MarketplaceArtifact = z.input<typeof MarketplaceArtifactSchema>;
export type ParsedMarketplaceArtifact = z.output<typeof MarketplaceArtifactSchema>;
