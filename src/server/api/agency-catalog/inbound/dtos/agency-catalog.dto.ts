import { z } from 'zod';

export const AgencyCatalogTypeSchema = z.enum(['agent', 'agency']);

export const BrowseAgencyCatalogInputSchema = z.object({
  type: AgencyCatalogTypeSchema.optional(),
  page: z.number().int().min(1).default(1),
  limit: z.number().int().min(1).max(100).default(20),
});
export type BrowseAgencyCatalogInput = z.infer<typeof BrowseAgencyCatalogInputSchema>;

export const PublishAgencyInputSchema = z.object({
  type: AgencyCatalogTypeSchema,
  name: z.string().min(1),
  description: z.string().min(1),
  packageJson: z.record(z.string(), z.unknown()),
  version: z.string().optional(),
  price: z.number().min(0).default(0),
  currency: z.string().default('USD'),
  tags: z.array(z.string()).default([]),
});
export type PublishAgencyInput = z.infer<typeof PublishAgencyInputSchema>;

export const AgencyCatalogEntryOutputSchema = z.object({
  id: z.string(),
  ref: z.string(),
  name: z.string(),
  description: z.string(),
  type: z.string(),
  packageJson: z.record(z.string(), z.unknown()),
  version: z.string().nullable(),
  publisherId: z.string(),
  price: z.number(),
  currency: z.string(),
  status: z.string(),
  tags: z.array(z.string()),
  downloadCount: z.number(),
});

export const BrowseAgencyCatalogOutputSchema = z.object({
  entries: z.array(AgencyCatalogEntryOutputSchema),
  total: z.number(),
  page: z.number(),
});
