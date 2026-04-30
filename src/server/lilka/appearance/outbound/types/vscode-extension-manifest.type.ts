import { z } from 'zod';

const VsCodeThemeContributionSchema = z.object({
  id: z.string().min(1).optional(),
  label: z.string().min(1),
  path: z.string().min(1),
  uiTheme: z.enum(['vs', 'vs-dark', 'vs-light', 'hc-black', 'hc-light']).optional(),
});

const VsCodeIconThemeContributionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  path: z.string().min(1),
});

const VsCodeProductIconThemeContributionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  path: z.string().min(1),
});

export const VsCodeExtensionManifestSchema = z.object({
  publisher: z.string().min(1).optional(),
  name: z.string().min(1),
  version: z.string().min(1).optional(),
  displayName: z.string().min(1).optional(),
  contributes: z
    .object({
      themes: z.array(VsCodeThemeContributionSchema).optional(),
      iconThemes: z.array(VsCodeIconThemeContributionSchema).optional(),
      productIconThemes: z.array(VsCodeProductIconThemeContributionSchema).optional(),
    })
    .optional(),
});

export type VsCodeExtensionManifest = z.infer<typeof VsCodeExtensionManifestSchema>;
export type VsCodeThemeContribution = z.infer<typeof VsCodeThemeContributionSchema>;
