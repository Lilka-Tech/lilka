import { z } from 'zod';
import { MarketplaceVersionSchema } from '@/server/shared/marketplace/policies/publication-version.policy';

export const SkillCatalogSourceSchema = z.enum(['skills-sh', 'huggingface', 'skillregistry', 'lilka-published']);

export const SearchSkillsInputSchema = z.object({
  query: z.string().default(''),
  limit: z.number().int().min(1).max(50).default(20),
  source: SkillCatalogSourceSchema.optional(),
});
export type SearchSkillsInput = z.infer<typeof SearchSkillsInputSchema>;

export const SkillCatalogFileSchema = z.object({
  path: z.string(),
  content: z.string(),
});

export const SkillCatalogScriptSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  args: z.record(z.string(), z.string()).optional(),
});

export const SkillCatalogListingOutputSchema = z.object({
  id: z.string(),
  ref: z.string(),
  name: z.string(),
  description: z.string(),
  source: z.string(),
  version: z.string().nullable(),
  publisherId: z.string().nullable(),
  price: z.number(),
  currency: z.string(),
  status: z.string(),
  tags: z.array(z.string()),
  downloadCount: z.number(),
});

export const SkillPackageArtifactOutputSchema = z.object({
  files: z.array(SkillCatalogFileSchema).nullable(),
  scripts: z.array(SkillCatalogScriptSchema).nullable(),
});

export const SkillCatalogEntryOutputSchema = SkillCatalogListingOutputSchema.extend({
  artifact: SkillPackageArtifactOutputSchema,
});

export const PublishSkillInputSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  files: z.array(SkillCatalogFileSchema).min(1),
  scripts: z.array(SkillCatalogScriptSchema).default([]),
  version: MarketplaceVersionSchema.optional(),
  price: z.number().min(0).default(0),
  currency: z.string().default('USD'),
  tags: z.array(z.string()).default([]),
});
export type PublishSkillInput = z.infer<typeof PublishSkillInputSchema>;

export const DownloadSkillInputSchema = z.object({
  ref: z.string().min(1),
});
export type DownloadSkillInput = z.infer<typeof DownloadSkillInputSchema>;
