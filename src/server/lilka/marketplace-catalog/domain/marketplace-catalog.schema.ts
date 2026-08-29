import { z } from 'zod';

export const MarketplaceCatalogEntrySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  type: z.enum(['agent', 'agency', 'skill', 'theme', 'iconTheme']),
  repository: z.literal('Lilka-Tech/lilka-marketplace'),
  path: z.string().regex(/^packages\/free\/[A-Za-z0-9._/-]+$/),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  version: z.string().min(1),
  downloads: z.number().int().nonnegative().default(0),
  tags: z.array(z.string()).default([]),
  publishedAt: z.string().datetime(),
});

export const MarketplaceCatalogSchema = z.object({
  schemaVersion: z.literal(1),
  version: z.number().int().nonnegative(),
  generatedAt: z.string().datetime(),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  entries: z.array(MarketplaceCatalogEntrySchema),
});

export const BrowseMarketplaceCatalogInputSchema = z.object({
  query: z.string().max(200).default(''),
  types: z.array(MarketplaceCatalogEntrySchema.shape.type).max(5).optional(),
  limit: z.number().int().min(1).max(200).default(100),
});

export const MarketplaceCatalogEntriesSchema = z.array(MarketplaceCatalogEntrySchema);
export const DownloadMarketplacePackageInputSchema = z.object({ id: z.string().min(1), version: z.string().min(1) });
export const DownloadMarketplacePackageOutputSchema = z.object({ entry: MarketplaceCatalogEntrySchema, packageJson: z.record(z.string(), z.unknown()) });

export type MarketplaceCatalogEntry = z.infer<typeof MarketplaceCatalogEntrySchema>;
export type BrowseMarketplaceCatalogInput = z.infer<typeof BrowseMarketplaceCatalogInputSchema>;
export type DownloadMarketplacePackageInput = z.infer<typeof DownloadMarketplacePackageInputSchema>;
