import { z } from 'zod';

export const MarketplaceCatalogEntrySchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    description: z.string().default(''),
    type: z.enum(['agent', 'agency', 'skill', 'theme', 'iconTheme', 'plugin', 'tool', 'toolPack']),
    repository: z.literal('Lilka-Tech/lilka-marketplace'),
    path: z.string().regex(/^packages\/free\/[A-Za-z0-9._/-]+$/),
    commit: z.string().regex(/^[a-f0-9]{40}$/),
    digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    version: z.string().min(1),
    downloads: z.number().int().nonnegative().default(0),
    tags: z.array(z.string()).default([]),
    publishedAt: z.string().datetime(),
    archivePath: z
      .string()
      .regex(/^packages\/free\/[A-Za-z0-9._/-]+\.zip$/)
      .optional(),
    archiveDigest: z
      .string()
      .regex(/^sha256:[a-f0-9]{64}$/)
      .optional(),
    pluginFormat: z.enum(['codex', 'claude']).optional(),
    license: z.string().max(200).optional(),
    redistributionAttested: z.boolean().optional(),
    compatibilityReportVersion: z.number().int().positive().optional(),
  })
  .superRefine((entry, context) => {
    if (entry.type !== 'plugin') return;
    for (const [field, value] of [
      ['archivePath', entry.archivePath],
      ['archiveDigest', entry.archiveDigest],
      ['pluginFormat', entry.pluginFormat],
      ['license', entry.license],
    ] as const)
      if (!value) context.addIssue({ code: 'custom', path: [field], message: `${field} is required for plugins` });
    if (entry.redistributionAttested !== true)
      context.addIssue({ code: 'custom', path: ['redistributionAttested'], message: 'Plugin redistribution must be attested' });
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
  types: z.array(MarketplaceCatalogEntrySchema.shape.type).max(8).optional(),
  limit: z.number().int().min(1).max(200).default(100),
});

export const MarketplaceCatalogEntriesSchema = z.array(MarketplaceCatalogEntrySchema);
export const DownloadMarketplacePackageInputSchema = z.object({ id: z.string().min(1), version: z.string().min(1) });
export const DownloadMarketplacePackageOutputSchema = z.object({ entry: MarketplaceCatalogEntrySchema, packageJson: z.record(z.string(), z.unknown()) });
export const InstallGitPluginInputSchema = DownloadMarketplacePackageInputSchema.extend({
  scope: z.enum(['personal', 'project']),
  projectId: z.uuid().nullable().optional(),
});

export type MarketplaceCatalogEntry = z.infer<typeof MarketplaceCatalogEntrySchema>;
export type BrowseMarketplaceCatalogInput = z.infer<typeof BrowseMarketplaceCatalogInputSchema>;
export type DownloadMarketplacePackageInput = z.infer<typeof DownloadMarketplacePackageInputSchema>;
