import { z } from 'zod';
import { MarketplaceCatalogEntryV2Schema } from './marketplace-catalog.schema';

export const FreePublicationTypeSchema = z.enum(['agent', 'agency', 'skill', 'theme', 'iconTheme', 'plugin', 'tool', 'toolPack', 'hook']);
export const GithubRepositoryNameSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\/[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/);
export const PublishFreePackageInputSchema = z.object({
  repository: GithubRepositoryNameSchema,
  path: z.string().min(1).max(300),
  type: FreePublicationTypeSchema,
  name: z.string().trim().min(1).max(200),
  description: z.string().max(20_000).default(''),
  version: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/),
  tags: z.array(z.string().min(1).max(80)).max(30).default([]),
  license: z.string().max(200).optional(),
  pluginFormat: z.enum(['codex', 'claude']).optional(),
  files: z
    .array(z.object({ path: z.string().min(1).max(500), content: z.string().max(12 * 1024 * 1024), encoding: z.enum(['utf8', 'base64']).default('utf8') }))
    .min(1)
    .max(512),
});
export type PublishFreePackageInput = z.infer<typeof PublishFreePackageInputSchema>;
export const PublishFreePackageOutputSchema = z.object({
  status: z.enum(['proposed', 'alreadyPublished']),
  artifactCommit: z.string(),
  artifactUrl: z.string().url(),
  pullRequestUrl: z.string().url().nullable(),
  catalogEntry: MarketplaceCatalogEntryV2Schema,
});
export const PublicationRepositoriesOutputSchema = z.object({
  login: z.string(),
  repositories: z.array(z.object({ fullName: z.string(), defaultBranch: z.string(), url: z.string().url() })),
});
