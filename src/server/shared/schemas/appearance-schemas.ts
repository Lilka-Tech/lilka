import { z } from 'zod';

export const AppearanceThemeModeHintSchema = z.enum(['light', 'dark']);
export const WorkspaceNavPlacementSchema = z.enum(['left', 'top', 'bottom']);
export const CodeActivityPlacementSchema = z.enum(['left', 'top', 'bottom']);
export const CodeChatPlacementSchema = z.enum(['right', 'left', 'bottom']);
export const CodePanelPlacementSchema = z.enum(['bottom', 'right']);

export const APPEARANCE_THEME_TOKEN_NAMES = [
  '--lk-bg',
  '--lk-bg-2',
  '--lk-bg-3',
  '--lk-panel',
  '--lk-border',
  '--lk-border-strong',
  '--lk-divider',
  '--lk-fg',
  '--lk-fg-2',
  '--lk-fg-3',
  '--lk-fg-4',
  '--lk-accent',
  '--lk-accent-2',
  '--lk-accent-soft',
  '--lk-accent-ring',
  '--lk-ok',
  '--lk-ok-soft',
  '--lk-run',
  '--lk-run-soft',
  '--lk-err',
  '--lk-err-soft',
  '--lk-info',
  '--lk-info-soft',
] as const;

export const AppearanceThemeTokenNameSchema = z.enum(APPEARANCE_THEME_TOKEN_NAMES);

export const APPEARANCE_FILE_ICON_NAMES = [
  'File',
  'Folder',
  'Sparkles',
  'Code',
  'DB',
  'Settings',
  'Terminal',
  'Git',
  'Box',
  'Layers',
  'Hash',
  'Web',
  'Prompt',
  'Model',
  'Check',
] as const;

export const AppearanceFileIconNameSchema = z.enum(APPEARANCE_FILE_ICON_NAMES);

export const AppearanceThemeTokensSchema = z.record(z.string(), z.string().min(1)).superRefine((tokens, ctx) => {
  const allowed = new Set<string>(APPEARANCE_THEME_TOKEN_NAMES);
  for (const key of Object.keys(tokens)) {
    if (!allowed.has(key)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [key],
        message: `Token '${key}' is not allowed in themes`,
      });
    }
  }
});

export const AppearanceThemePreviewSchema = z
  .object({
    background: z.string().optional(),
    foreground: z.string().optional(),
    accent: z.string().optional(),
  })
  .optional();

export const AppearanceThemeArtifactSchema = z.object({
  manifestVersion: z.literal('1.0').default('1.0'),
  type: z.literal('theme'),
  name: z.string().min(1).max(120),
  description: z.string().min(1),
  semver: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, 'Must follow semver'),
  modeHint: AppearanceThemeModeHintSchema,
  tokens: AppearanceThemeTokensSchema,
  preview: AppearanceThemePreviewSchema,
});

export const AppearanceIconThemeArtifactSchema = z
  .object({
    manifestVersion: z.literal('1.0').default('1.0'),
    type: z.literal('iconTheme'),
    name: z.string().min(1).max(120),
    description: z.string().min(1),
    semver: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, 'Must follow semver'),
    fileIcons: z.record(z.string(), AppearanceFileIconNameSchema).default({}),
    folderIcons: z.record(z.string(), AppearanceFileIconNameSchema).default({}),
    fallback: z.object({
      file: AppearanceFileIconNameSchema,
      folder: AppearanceFileIconNameSchema,
      folderOpen: AppearanceFileIconNameSchema,
    }),
  })
  .superRefine((data, ctx) => {
    if (!data.fallback.file || !data.fallback.folder || !data.fallback.folderOpen) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['fallback'],
        message: 'Icon themes must define file, folder and folderOpen fallbacks',
      });
    }
  });

export const AppearanceWorkspacePreferencesSchema = z.object({
  workspaceNavPlacement: WorkspaceNavPlacementSchema.default('left'),
  codeActivityPlacement: CodeActivityPlacementSchema.default('left'),
  codeChatPlacement: CodeChatPlacementSchema.default('right'),
  codePanelPlacement: CodePanelPlacementSchema.default('bottom'),
});

export type AppearanceThemeArtifact = z.infer<typeof AppearanceThemeArtifactSchema>;
export type AppearanceIconThemeArtifact = z.infer<typeof AppearanceIconThemeArtifactSchema>;
export type AppearanceWorkspacePreferences = z.infer<typeof AppearanceWorkspacePreferencesSchema>;
export type AppearanceFileIconName = z.infer<typeof AppearanceFileIconNameSchema>;
