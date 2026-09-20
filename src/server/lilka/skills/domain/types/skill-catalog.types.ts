import { z } from 'zod';
import { ManifestScriptSchema } from './skill.types';

export const SkillCatalogSourceSchema = z.enum(['installed', 'lilka-marketplace', 'skills-sh', 'huggingface', 'skillregistry']);

export const SearchSkillCatalogInputSchema = z.object({
  query: z.string().optional().default(''),
  sources: z.array(SkillCatalogSourceSchema).optional(),
  limit: z.number().int().min(1).max(50).optional().default(20),
  include_files: z.boolean().optional().default(false),
});

export const ReadSkillCatalogInputSchema = z.object({
  ref: z.string().min(1),
  path: z.string().min(1).optional(),
});

export const InstallCatalogSkillInputSchema = z.object({
  ref: z.string().min(1),
});

export const ExecuteSkillCatalogScriptInputSchema = z.object({
  ref: z.string().min(1),
  scriptName: z.string().min(1),
  args: z.record(z.string(), z.string()).optional().default({}),
});

export const SkillCatalogFileSchema = z.object({
  path: z.string(),
  content: z.string().optional(),
});

export const SkillCatalogResultSchema = z.object({
  ref: z.string(),
  name: z.string(),
  description: z.string(),
  source: SkillCatalogSourceSchema,
  installed: z.boolean(),
  files: z.array(SkillCatalogFileSchema).optional(),
  scripts: z.array(ManifestScriptSchema).optional(),
  usageCount: z.number().optional(),
  url: z.string().optional(),
});

export const SearchSkillCatalogOutputSchema = z.array(SkillCatalogResultSchema);

export const ReadSkillCatalogOutputSchema = z.object({
  name: z.string(),
  path: z.string(),
  content: z.string(),
  scripts: z.array(ManifestScriptSchema),
});

export const InstallCatalogSkillOutputSchema = z.object({
  success: z.boolean(),
  skillId: z.string().nullable(),
});

export const ExecuteSkillCatalogScriptOutputSchema = z.object({
  stdout: z.string(),
  stderr: z.string(),
});

export const SaveRemoteSkillInputSchema = z.object({
  source: z.object({ catalogId: z.string().min(1), version: z.string().min(1), digest: z.string().regex(/^(?:sha256:)?[a-f0-9]{64}$/) }).optional(),
  name: z.string().min(1),
  description: z.string().min(1),
  files: z.array(z.object({ path: z.string(), content: z.string() })).min(1),
});

export type SkillCatalogSource = z.infer<typeof SkillCatalogSourceSchema>;
export type SearchSkillCatalogInput = z.infer<typeof SearchSkillCatalogInputSchema>;
export type ReadSkillCatalogInput = z.infer<typeof ReadSkillCatalogInputSchema>;
export type InstallCatalogSkillInput = z.infer<typeof InstallCatalogSkillInputSchema>;
export type ExecuteSkillCatalogScriptInput = z.infer<typeof ExecuteSkillCatalogScriptInputSchema>;
export type SkillCatalogFile = z.infer<typeof SkillCatalogFileSchema>;
export type SkillCatalogResult = z.infer<typeof SkillCatalogResultSchema>;
export type ReadSkillCatalogOutput = z.infer<typeof ReadSkillCatalogOutputSchema>;
export type InstallCatalogSkillOutput = z.infer<typeof InstallCatalogSkillOutputSchema>;
export type ExecuteSkillCatalogScriptOutput = z.infer<typeof ExecuteSkillCatalogScriptOutputSchema>;
export type SaveRemoteSkillInput = z.infer<typeof SaveRemoteSkillInputSchema>;
