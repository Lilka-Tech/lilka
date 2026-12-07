import { z } from 'zod';

// Accepted solely to decode archived catalog records; no runtime settings are applied.
const LegacyBehaviorPackageSchema = z.record(z.string(), z.object({ enabled: z.boolean(), prompts: z.record(z.string(), z.string()).optional() }).strict());

const CatalogEntryTypeSchema = z.enum(['agent', 'agency', 'skill', 'theme', 'iconTheme', 'plugin', 'tool', 'toolPack', 'hook']);

export const MarketplaceCatalogSourceSchema = z.object({
  kind: z.literal('github'),
  owner: z.string().min(1),
  repo: z.string().min(1),
  ref: z.string().regex(/^[a-f0-9]{40}$/),
  path: z.string().default('.'),
  format: z.enum(['auto', 'claude', 'codex']).default('auto'),
});

export const MarketplaceCatalogEntryV1Schema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    description: z.string().default(''),
    type: CatalogEntryTypeSchema,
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
    systemBehaviors: LegacyBehaviorPackageSchema.optional(),
  })
  .superRefine((entry, context) => {
    if (entry.type !== 'plugin') return;
    const usesLegacyArchive = Boolean(entry.archivePath || entry.archiveDigest);
    if (!usesLegacyArchive) return;
    for (const [field, value] of [
      ['archivePath', entry.archivePath],
      ['archiveDigest', entry.archiveDigest],
      ['pluginFormat', entry.pluginFormat],
      ['license', entry.license],
    ] as const)
      if (!value) context.addIssue({ code: 'custom', path: [field], message: `${field} is required for legacy archived plugins` });
    if (entry.redistributionAttested !== true)
      context.addIssue({ code: 'custom', path: ['redistributionAttested'], message: 'Plugin redistribution must be attested' });
  });

export const MarketplaceCatalogEntryV2Schema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    description: z.string().default(''),
    type: CatalogEntryTypeSchema,
    source: MarketplaceCatalogSourceSchema,
    digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    version: z.string().min(1),
    downloads: z.number().int().nonnegative().default(0),
    tags: z.array(z.string()).default([]),
    publishedAt: z.string().datetime(),
    pluginFormat: z.enum(['codex', 'claude']).optional(),
    license: z.string().max(200).optional(),
    systemBehaviors: LegacyBehaviorPackageSchema.optional(),
  })
  .superRefine((entry, context) => {
    if (entry.type !== 'plugin') return;
    if (!entry.pluginFormat && entry.source.format === 'auto')
      context.addIssue({ code: 'custom', path: ['pluginFormat'], message: 'pluginFormat is required when source.format is auto' });
  });

export const MarketplaceCatalogEntrySchema = z.union([MarketplaceCatalogEntryV1Schema, MarketplaceCatalogEntryV2Schema]);

export const MarketplaceCatalogV1Schema = z.object({
  schemaVersion: z.literal(1),
  version: z.number().int().nonnegative(),
  generatedAt: z.string().datetime(),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  entries: z.array(MarketplaceCatalogEntryV1Schema),
});

export const MarketplaceCatalogV2Schema = z.object({
  schemaVersion: z.literal(2),
  version: z.number().int().nonnegative(),
  generatedAt: z.string().datetime(),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  entries: z.array(MarketplaceCatalogEntryV2Schema),
});

export const MarketplaceCatalogSchema = z.discriminatedUnion('schemaVersion', [MarketplaceCatalogV1Schema, MarketplaceCatalogV2Schema]);

export type MarketplaceCatalogEntryV1 = z.infer<typeof MarketplaceCatalogEntryV1Schema>;
export type MarketplaceCatalogEntryV2 = z.infer<typeof MarketplaceCatalogEntryV2Schema>;
export type MarketplaceCatalogEntry = z.infer<typeof MarketplaceCatalogEntrySchema>;

export type ResolvedMarketplaceCatalogEntry = {
  id: string;
  name: string;
  description: string;
  type: z.infer<typeof CatalogEntryTypeSchema>;
  repository: string;
  commit: string;
  path: string;
  digest: string;
  version: string;
  downloads: number;
  tags: string[];
  publishedAt: string;
  archivePath?: string;
  archiveDigest?: string;
  pluginFormat?: 'codex' | 'claude';
  license?: string;
  redistributionAttested?: boolean;
};

export function resolveMarketplaceCatalogEntry(entry: MarketplaceCatalogEntry): ResolvedMarketplaceCatalogEntry {
  if ('source' in entry) {
    const format = entry.pluginFormat ?? (entry.source.format === 'auto' ? undefined : entry.source.format);
    return {
      id: entry.id,
      name: entry.name,
      description: entry.description,
      type: entry.type,
      repository: `${entry.source.owner}/${entry.source.repo}`,
      commit: /^[a-f0-9]{40}$/i.test(entry.source.ref) ? entry.source.ref.toLowerCase() : entry.source.ref,
      path: entry.source.path === '.' ? '' : entry.source.path.replace(/^\.\//, '').replace(/\/$/, ''),
      digest: entry.digest,
      version: entry.version,
      downloads: entry.downloads,
      tags: entry.tags,
      publishedAt: entry.publishedAt,
      pluginFormat: format,
      license: entry.license,
    };
  }
  return {
    id: entry.id,
    name: entry.name,
    description: entry.description,
    type: entry.type,
    repository: entry.repository,
    commit: entry.commit,
    path: entry.path,
    digest: entry.digest,
    version: entry.version,
    downloads: entry.downloads,
    tags: entry.tags,
    publishedAt: entry.publishedAt,
    archivePath: entry.archivePath,
    archiveDigest: entry.archiveDigest,
    pluginFormat: entry.pluginFormat,
    license: entry.license,
    redistributionAttested: entry.redistributionAttested,
  };
}

export const BrowseMarketplaceCatalogInputSchema = z.object({
  query: z.string().max(200).default(''),
  types: z.array(CatalogEntryTypeSchema).max(9).optional(),
  limit: z.number().int().min(1).max(200).default(100),
});

export const MarketplaceCatalogEntriesSchema = z.array(MarketplaceCatalogEntrySchema);
export const DownloadMarketplacePackageInputSchema = z.object({ id: z.string().min(1), version: z.string().min(1) });
export const DownloadMarketplacePackageOutputSchema = z.object({
  entry: MarketplaceCatalogEntrySchema,
  packageJson: z.record(z.string(), z.unknown()),
});
export const InstallGitPluginInputSchema = DownloadMarketplacePackageInputSchema.extend({
  scope: z.enum(['personal', 'project']),
  projectId: z.uuid().nullable().optional(),
});

export type BrowseMarketplaceCatalogInput = z.infer<typeof BrowseMarketplaceCatalogInputSchema>;
export type DownloadMarketplacePackageInput = z.infer<typeof DownloadMarketplacePackageInputSchema>;
