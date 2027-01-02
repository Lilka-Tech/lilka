import { z } from 'zod';

export const OpenVsxAppearanceTypeSchema = z.enum(['theme', 'iconTheme']);
export type OpenVsxAppearanceType = z.infer<typeof OpenVsxAppearanceTypeSchema>;

export const SearchOpenVsxAppearancesInputSchema = z.object({
  query: z.string().max(200).default(''),
  types: z.array(OpenVsxAppearanceTypeSchema).max(2).optional(),
  limit: z.number().int().min(1).max(60).default(24),
});
export type SearchOpenVsxAppearancesInput = z.infer<typeof SearchOpenVsxAppearancesInputSchema>;

export const OpenVsxAppearanceListingSchema = z.object({
  id: z.string().min(1),
  extensionId: z.string().min(1),
  type: OpenVsxAppearanceTypeSchema,
  name: z.string().min(1),
  description: z.string().default(''),
  version: z.string().min(1),
  publisher: z.string().min(1),
  downloads: z.number().int().nonnegative().default(0),
  publishedAt: z.string(),
  tags: z.array(z.string()).default([]),
  iconUrl: z.string().nullable().default(null),
});
export type OpenVsxAppearanceListing = z.infer<typeof OpenVsxAppearanceListingSchema>;

export const SearchOpenVsxAppearancesOutputSchema = z.object({
  items: z.array(OpenVsxAppearanceListingSchema),
  degraded: z.boolean().default(false),
});
export type SearchOpenVsxAppearancesOutput = z.infer<typeof SearchOpenVsxAppearancesOutputSchema>;

export const InstallOpenVsxAppearanceInputSchema = z.object({
  id: z.string().min(1),
  type: OpenVsxAppearanceTypeSchema,
  version: z.string().min(1).optional(),
  activate: z.boolean().default(true),
});
export type InstallOpenVsxAppearanceInput = z.infer<typeof InstallOpenVsxAppearanceInputSchema>;

export const InstallOpenVsxAppearanceOutputSchema = z.object({
  id: z.string().min(1),
  marketplaceId: z.string().min(1),
  type: OpenVsxAppearanceTypeSchema,
  name: z.string().min(1),
  version: z.string().min(1),
});
export type InstallOpenVsxAppearanceOutput = z.infer<typeof InstallOpenVsxAppearanceOutputSchema>;

export const PreviewOpenVsxThemeInputSchema = z.object({
  id: z.string().min(1),
  version: z.string().min(1).optional(),
});
export type PreviewOpenVsxThemeInput = z.infer<typeof PreviewOpenVsxThemeInputSchema>;

export const PreviewOpenVsxThemeOutputSchema = z.object({
  marketplaceId: z.string().min(1),
  name: z.string().min(1),
  version: z.string().min(1),
  tokens: z.record(z.string(), z.string()),
  preview: z.record(z.string(), z.unknown()).nullable(),
});
export type PreviewOpenVsxThemeOutput = z.infer<typeof PreviewOpenVsxThemeOutputSchema>;
