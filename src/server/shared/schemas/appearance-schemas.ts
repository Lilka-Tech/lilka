import { z } from 'zod';

export const AppearanceThemeModeHintSchema = z.enum(['light', 'dark']);
export const AppearanceSpaceSchema = z.enum(['default', 'code', 'cowork']);
export const AppearanceExtensionSourceSchema = z.enum(['builtin', 'local-catalog', 'vsix', 'open-vsx', 'lilka-marketplace']);
export const MarketplaceAppearanceExtensionSourceSchema = z.enum(['local-catalog', 'open-vsx', 'lilka-marketplace', 'vsix']);
export const MarketplaceAppearanceExtensionCategorySchema = z.enum(['icon-theme', 'color-theme', 'product-icon-theme']);
export const MarketplaceAppearanceExtensionFilterSchema = z.enum(['all', 'icon-theme', 'color-theme', 'installed', 'compatible']);
export const MarketplaceAppearanceExtensionSourceFilterSchema = z.enum(['local-catalog', 'open-vsx', 'lilka-marketplace', 'vsix']);
export const AppearanceColorUiThemeSchema = z.enum(['vs-dark', 'vs-light', 'hc-black', 'hc-light']);
export const WorkspaceNavPlacementSchema = z.enum(['left', 'top', 'bottom']);
export const CodeActivityPlacementSchema = z.enum(['left', 'top', 'bottom']);
export const CodeChatPlacementSchema = z.enum(['right', 'left', 'bottom']);
export const CodePanelPlacementSchema = z.enum(['bottom', 'right']);
export const CodeExplorerViewModeSchema = z.enum(['tree', 'grid']);
export const CodeExplorerTreeDensitySchema = z.enum(['compact', 'default', 'comfortable']);
export type CodeExplorerTreeDensity = z.infer<typeof CodeExplorerTreeDensitySchema>;

export const AppearanceBackgroundKindSchema = z.enum(['none', 'static', 'ambient', 'reactive']);
export const AppearanceBackgroundRendererSchema = z.enum(['css', 'canvas2d', 'react-bits']);

export const REACT_BITS_BACKGROUND_EFFECTS = [
  'rb-aurora',
  'rb-soft-aurora',
  'rb-particles',
  'rb-plasma',
  'rb-grainient',
  'rb-light-rays',
  'rb-waves',
  'rb-threads',
  'rb-ripple-grid',
] as const;

export type ReactBitsBackgroundEffect = (typeof REACT_BITS_BACKGROUND_EFFECTS)[number];

export const AppearanceBackgroundEffectSchema = z.enum([
  'none',
  'dots',
  'grid',
  'lines',
  'noise',
  'gradient-flow',
  'aurora',
  'particles',
  'orb',
  ...REACT_BITS_BACKGROUND_EFFECTS,
]);
export const AppearanceBackgroundActivitySchema = z.enum([
  'idle',
  'pending',
  'thinking',
  'responding',
  'tool-running',
  'tool-error',
  'compacting',
  'compaction-error',
  'awaiting-user',
  'completed',
  'error',
  'cancelled',
]);

export const AppearanceBackgroundDefinitionSchema = z
  .object({
    manifestVersion: z.literal('1.0').default('1.0'),
    kind: AppearanceBackgroundKindSchema,
    renderer: AppearanceBackgroundRendererSchema,
    effect: AppearanceBackgroundEffectSchema,
    colors: z
      .array(
        z
          .string()
          .trim()
          .regex(/^(?:#[0-9a-f]{3,8}|var\(--lk-[a-z0-9-]+\))$/i, 'Use a hex color or a Lilka theme token'),
      )
      .min(1)
      .max(4),
    opacity: z.number().min(0).max(1).default(0.18),
    scale: z.number().min(8).max(128).default(24),
    intensity: z.number().min(0).max(1).default(0.5),
    speed: z.number().min(0).max(2).default(0.5),
    reactive: z.boolean().default(false),
  })
  .superRefine((value, ctx) => {
    const expected = expectedBackgroundContract(value.effect);
    if (value.kind !== expected.kind)
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['kind'], message: `Effect ${value.effect} requires kind ${expected.kind}` });
    if (value.renderer !== expected.renderer)
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['renderer'], message: `Effect ${value.effect} requires renderer ${expected.renderer}` });
    if (value.effect === 'orb' && !value.reactive)
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['reactive'], message: 'Orb backgrounds must be reactive' });
    if (value.effect === 'rb-ripple-grid' && !value.reactive)
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['reactive'], message: 'Ripple grid backgrounds should be reactive for pointer ripples' });
  });

function expectedBackgroundContract(effect: z.infer<typeof AppearanceBackgroundEffectSchema>): {
  kind: z.infer<typeof AppearanceBackgroundKindSchema>;
  renderer: z.infer<typeof AppearanceBackgroundRendererSchema>;
} {
  if (effect === 'none') return { kind: 'none', renderer: 'css' };
  if ((REACT_BITS_BACKGROUND_EFFECTS as readonly string[]).includes(effect)) {
    if (effect === 'rb-ripple-grid') return { kind: 'reactive', renderer: 'react-bits' };
    return { kind: 'ambient', renderer: 'react-bits' };
  }
  if (['dots', 'grid', 'lines', 'noise'].includes(effect)) return { kind: 'static', renderer: 'css' };
  if (['gradient-flow', 'aurora'].includes(effect)) return { kind: 'ambient', renderer: 'css' };
  if (effect === 'orb') return { kind: 'reactive', renderer: 'canvas2d' };
  return { kind: 'ambient', renderer: 'canvas2d' };
}

export const AppearanceBackgroundRenderStateSchema = z.object({
  activity: AppearanceBackgroundActivitySchema,
  audioLevel: z.number().min(0).max(1).nullable(),
});

export const BUILTIN_APPEARANCE_EXTENSION_ID = 'lilka.builtin';
export const BUILTIN_COLOR_THEME_ID = 'lilka.default-color';
export const BUILTIN_ICON_THEME_ID = 'lilka.default-icons';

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

export const APPEARANCE_VSCODE_COLOR_TOKEN_TO_LILKA_TOKEN = {
  'editor.background': '--lk-bg',
  'editor.foreground': '--lk-fg',
  'editorLineNumber.foreground': '--lk-fg-4',
  'editorLineNumber.activeForeground': '--lk-fg-2',
  'sideBar.background': '--lk-bg-2',
  'sideBar.foreground': '--lk-fg-2',
  'sideBar.border': '--lk-border',
  'sideBarTitle.foreground': '--lk-fg',
  'activityBar.background': '--lk-bg-3',
  'activityBar.foreground': '--lk-fg',
  'activityBar.inactiveForeground': '--lk-fg-3',
  'activityBar.border': '--lk-border',
  'activityBarBadge.background': '--lk-accent',
  'activityBarBadge.foreground': '--lk-bg',
  'panel.background': '--lk-panel',
  'panel.foreground': '--lk-fg',
  'panel.border': '--lk-border',
  'button.background': '--lk-accent',
  'button.foreground': '--lk-bg',
  'button.hoverBackground': '--lk-accent-2',
  'input.background': '--lk-bg-3',
  'input.foreground': '--lk-fg',
  'input.border': '--lk-border',
  'input.placeholderForeground': '--lk-fg-3',
  'list.activeSelectionBackground': '--lk-accent-soft',
  'list.activeSelectionForeground': '--lk-accent',
  'list.inactiveSelectionBackground': '--lk-bg-3',
  'list.inactiveSelectionForeground': '--lk-fg-2',
  'list.hoverBackground': '--lk-bg-3',
  'list.hoverForeground': '--lk-fg',
  'widget.border': '--lk-border',
  'dropdown.border': '--lk-border',
  'editorGroup.border': '--lk-border',
  errorForeground: '--lk-err',
  'notificationsInfoIcon.foreground': '--lk-info',
  'charts.green': '--lk-ok',
  foreground: '--lk-fg',
  descriptionForeground: '--lk-fg-3',
  disabledForeground: '--lk-fg-4',
  focusBorder: '--lk-accent-ring',
  contrastBorder: '--lk-border-strong',
  border: '--lk-border',
} as const satisfies Record<string, (typeof APPEARANCE_THEME_TOKEN_NAMES)[number]>;

export const APPEARANCE_VSCODE_COLOR_TOKEN_NAMES = Object.keys(APPEARANCE_VSCODE_COLOR_TOKEN_TO_LILKA_TOKEN);

export const LILKA_DEFAULT_THEME_TOKENS = {
  light: {
    '--lk-bg': 'oklch(0.99 0.003 300)',
    '--lk-bg-2': 'oklch(0.975 0.004 300)',
    '--lk-bg-3': 'oklch(0.96 0.005 300)',
    '--lk-panel': '#ffffff',
    '--lk-border': 'oklch(0.92 0.005 300)',
    '--lk-border-strong': 'oklch(0.86 0.008 300)',
    '--lk-divider': 'oklch(0.94 0.004 300)',
    '--lk-fg': 'oklch(0.22 0.01 300)',
    '--lk-fg-2': 'oklch(0.40 0.01 300)',
    '--lk-fg-3': 'oklch(0.55 0.01 300)',
    '--lk-fg-4': 'oklch(0.70 0.008 300)',
    '--lk-accent': 'oklch(0.58 0.16 300)',
    '--lk-accent-2': 'oklch(0.52 0.18 300)',
    '--lk-accent-soft': 'oklch(0.95 0.03 300)',
    '--lk-accent-ring': 'oklch(0.58 0.16 300 / 0.25)',
    '--lk-ok': 'oklch(0.62 0.13 150)',
    '--lk-ok-soft': 'oklch(0.95 0.04 150)',
    '--lk-run': 'oklch(0.68 0.14 75)',
    '--lk-run-soft': 'oklch(0.96 0.05 80)',
    '--lk-err': 'oklch(0.58 0.2 25)',
    '--lk-err-soft': 'oklch(0.95 0.04 25)',
    '--lk-info': 'oklch(0.60 0.13 230)',
    '--lk-info-soft': 'oklch(0.95 0.03 230)',
  },
  dark: {
    '--lk-bg': 'oklch(0.17 0.008 300)',
    '--lk-bg-2': 'oklch(0.20 0.009 300)',
    '--lk-bg-3': 'oklch(0.23 0.010 300)',
    '--lk-panel': 'oklch(0.21 0.009 300)',
    '--lk-border': 'oklch(0.28 0.010 300)',
    '--lk-border-strong': 'oklch(0.34 0.012 300)',
    '--lk-divider': 'oklch(0.26 0.010 300)',
    '--lk-fg': 'oklch(0.97 0.005 300)',
    '--lk-fg-2': 'oklch(0.82 0.008 300)',
    '--lk-fg-3': 'oklch(0.65 0.010 300)',
    '--lk-fg-4': 'oklch(0.50 0.010 300)',
    '--lk-accent': 'oklch(0.75 0.16 300)',
    '--lk-accent-2': 'oklch(0.70 0.18 300)',
    '--lk-accent-soft': 'oklch(0.28 0.06 300)',
    '--lk-accent-ring': 'oklch(0.75 0.16 300 / 0.35)',
    '--lk-ok': 'oklch(0.75 0.14 150)',
    '--lk-ok-soft': 'oklch(0.28 0.05 150)',
    '--lk-run': 'oklch(0.78 0.14 75)',
    '--lk-run-soft': 'oklch(0.30 0.05 75)',
    '--lk-err': 'oklch(0.72 0.18 25)',
    '--lk-err-soft': 'oklch(0.30 0.07 25)',
    '--lk-info': 'oklch(0.75 0.13 230)',
    '--lk-info-soft': 'oklch(0.28 0.05 230)',
  },
} as const satisfies Record<z.infer<typeof AppearanceThemeModeHintSchema>, Record<(typeof APPEARANCE_THEME_TOKEN_NAMES)[number], string>>;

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

const ALLOWED_LILKA_THEME_TOKENS = new Set<string>(APPEARANCE_THEME_TOKEN_NAMES);

export const AppearanceThemeTokensSchema = z.record(z.string(), z.string().min(1)).transform((tokens) => {
  const normalized: Partial<Record<(typeof APPEARANCE_THEME_TOKEN_NAMES)[number], string>> = {};

  for (const [vscodeToken, lilkaToken] of Object.entries(APPEARANCE_VSCODE_COLOR_TOKEN_TO_LILKA_TOKEN)) {
    const value = tokens[vscodeToken];
    if (value && normalized[lilkaToken] === undefined) normalized[lilkaToken] = value;
  }

  for (const [token, value] of Object.entries(tokens)) {
    if (ALLOWED_LILKA_THEME_TOKENS.has(token) && value) normalized[token as (typeof APPEARANCE_THEME_TOKEN_NAMES)[number]] = value;
  }

  return normalized;
});

export const AppearanceThemePreviewSchema = z
  .object({
    background: z.string().optional(),
    foreground: z.string().optional(),
    accent: z.string().optional(),
  })
  .optional();

export const IconThemeCapabilitiesSchema = z
  .object({
    fileIcons: z.boolean().optional(),
    folderIcons: z.boolean().optional(),
    svg: z.boolean().optional(),
    font: z.boolean().optional(),
  })
  .optional();

export const ProductIconThemeManifestSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  path: z.string().optional(),
  sourceExtensionId: z.string().min(1),
});

export const VsCodeColorThemeTokenColorSchema = z.object({
  name: z.string().optional(),
  scope: z.union([z.string(), z.array(z.string())]).optional(),
  settings: z
    .object({
      foreground: z.string().optional(),
      background: z.string().optional(),
      fontStyle: z.string().optional(),
    })
    .default({}),
});

export const VsCodeColorThemeDefinitionSchema = z.object({
  name: z.string().optional(),
  type: z.enum(['light', 'dark', 'hc']).optional(),
  colors: z.record(z.string(), z.string()).default({}),
  tokenColors: z.array(VsCodeColorThemeTokenColorSchema).default([]),
});

export const ColorThemeManifestSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  path: z.string().optional(),
  sourceExtensionId: z.string().min(1),
  uiTheme: AppearanceColorUiThemeSchema.optional(),
  definition: VsCodeColorThemeDefinitionSchema.optional(),
  tokens: AppearanceThemeTokensSchema.optional(),
  preview: AppearanceThemePreviewSchema,
});

export const ResolvedColorThemeSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  sourceExtensionId: z.string().min(1),
  uiTheme: AppearanceColorUiThemeSchema.optional(),
  tokens: AppearanceThemeTokensSchema,
  preview: AppearanceThemePreviewSchema,
  warnings: z.array(z.string()).default([]),
});

export const VsCodeIconDefinitionSchema = z.object({
  iconPath: z.string().optional(),
  fontCharacter: z.string().optional(),
  fontColor: z.string().optional(),
  fontId: z.string().optional(),
});

export const VsCodeIconFontSourceSchema = z.object({
  path: z.string().min(1),
  format: z.string().optional(),
});

export const VsCodeIconFontDefinitionSchema = z.object({
  id: z.string().min(1).optional(),
  src: z.array(VsCodeIconFontSourceSchema).default([]),
  weight: z.string().optional(),
  style: z.string().optional(),
});

export const VsCodeIconThemeDefinitionSchema = z.object({
  iconDefinitions: z.record(z.string(), VsCodeIconDefinitionSchema).default({}),
  file: z.string().optional(),
  folder: z.string().optional(),
  folderExpanded: z.string().optional(),
  fileExtensions: z.record(z.string(), z.string()).default({}),
  fileNames: z.record(z.string(), z.string()).default({}),
  folderNames: z.record(z.string(), z.string()).default({}),
  folderNamesExpanded: z.record(z.string(), z.string()).default({}),
  languageIds: z.record(z.string(), z.string()).default({}),
  hidesExplorerArrows: z.boolean().optional(),
  fonts: z.array(VsCodeIconFontDefinitionSchema).default([]),
});

export const ResolveIconInputSchema = z.object({
  space: z.enum(['code', 'cowork']),
  kind: z.enum(['file', 'folder']),
  name: z.string().min(1),
  path: z.string().optional(),
  extension: z.string().optional(),
  languageId: z.string().optional(),
  expanded: z.boolean().optional(),
});

export const ResolvedIconSchema = z.object({
  type: z.enum(['svg', 'image', 'font', 'fallback']),
  src: z.string().optional(),
  fontFamily: z.string().optional(),
  fontSrc: z.string().optional(),
  fontFormat: z.string().optional(),
  fontWeight: z.string().optional(),
  fontStyle: z.string().optional(),
  character: z.string().optional(),
  className: z.string().optional(),
  label: z.string().optional(),
});

export const ResolveIconsInputSchema = z.object({
  icons: z.array(ResolveIconInputSchema).min(1).max(200),
});

export const IconThemeResolutionSchema = z.object({
  themeId: z.string().min(1),
  definition: VsCodeIconThemeDefinitionSchema.optional(),
  basePath: z.string().optional(),
});

export const IconThemeManifestSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  path: z.string().optional(),
  sourceExtensionId: z.string().min(1),
  capabilities: IconThemeCapabilitiesSchema,
  definition: VsCodeIconThemeDefinitionSchema.optional(),
});

export const InstalledAppearanceExtensionSchema = z.object({
  id: z.string().min(1),
  publisher: z.string().optional(),
  name: z.string().min(1),
  version: z.string().optional(),
  displayName: z.string().optional(),
  source: AppearanceExtensionSourceSchema,
  iconThemes: z.array(IconThemeManifestSchema),
  colorThemes: z.array(ColorThemeManifestSchema),
  productIconThemes: z.array(ProductIconThemeManifestSchema).optional(),
  installedPath: z.string().optional(),
  enabled: z.boolean(),
});

export const MarketplaceAppearanceExtensionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  displayName: z.string().min(1),
  publisher: z.string().optional(),
  description: z.string().optional(),
  version: z.string().optional(),
  source: MarketplaceAppearanceExtensionSourceSchema,
  categories: z.array(MarketplaceAppearanceExtensionCategorySchema).min(1),
  downloadCount: z.number().int().nonnegative().optional(),
  publishedAt: z.string().optional(),
  compatible: z.boolean(),
  installed: z.boolean(),
  installable: z.boolean(),
  installUnavailableReason: z.string().optional(),
});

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
    definition: VsCodeIconThemeDefinitionSchema.optional(),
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
  codeHideConfiguredFiles: z.boolean().default(true),
  codeShowGitIgnoredFiles: z.boolean().default(false),
  codeHiddenFilePatterns: z.array(z.string()).default(['node_modules', '.git', '.DS_Store', 'dist', 'build', '.cache', '.next', '.nuxt']),
  codeExplorerViewMode: CodeExplorerViewModeSchema.default('tree'),
  codeExplorerTreeDensity: CodeExplorerTreeDensitySchema.default('default'),
  workShowGitTab: z.boolean().default(true),
});

export const AppearanceSettingsSchema = z.object({
  colorThemeId: z.string().min(1).default(BUILTIN_COLOR_THEME_ID),
  iconThemeBySpace: z
    .object({
      default: z.string().min(1).default(BUILTIN_ICON_THEME_ID),
      code: z.string().min(1).optional(),
      cowork: z.string().min(1).optional(),
    })
    .default({ default: BUILTIN_ICON_THEME_ID }),
  productIconThemeId: z.string().min(1).optional(),
});

export type AppearanceThemeArtifact = z.infer<typeof AppearanceThemeArtifactSchema>;
export type AppearanceIconThemeArtifact = z.infer<typeof AppearanceIconThemeArtifactSchema>;
export type AppearanceWorkspacePreferences = z.infer<typeof AppearanceWorkspacePreferencesSchema>;
export type AppearanceFileIconName = z.infer<typeof AppearanceFileIconNameSchema>;
export type AppearanceSpace = z.infer<typeof AppearanceSpaceSchema>;
export type AppearanceSettings = z.infer<typeof AppearanceSettingsSchema>;
export type AppearanceBackgroundKind = z.infer<typeof AppearanceBackgroundKindSchema>;
export type AppearanceBackgroundRenderer = z.infer<typeof AppearanceBackgroundRendererSchema>;
export type AppearanceBackgroundEffect = z.infer<typeof AppearanceBackgroundEffectSchema>;
export type AppearanceBackgroundActivity = z.infer<typeof AppearanceBackgroundActivitySchema>;
export type AppearanceBackgroundDefinition = z.infer<typeof AppearanceBackgroundDefinitionSchema>;
export type AppearanceBackgroundRenderState = z.infer<typeof AppearanceBackgroundRenderStateSchema>;
export type InstalledAppearanceExtension = z.infer<typeof InstalledAppearanceExtensionSchema>;
export type MarketplaceAppearanceExtension = z.infer<typeof MarketplaceAppearanceExtensionSchema>;
export type MarketplaceAppearanceExtensionFilter = z.infer<typeof MarketplaceAppearanceExtensionFilterSchema>;
export type MarketplaceAppearanceExtensionSource = z.infer<typeof MarketplaceAppearanceExtensionSourceFilterSchema>;
export type IconThemeManifest = z.infer<typeof IconThemeManifestSchema>;
export type ColorThemeManifest = z.infer<typeof ColorThemeManifestSchema>;
export type ProductIconThemeManifest = z.infer<typeof ProductIconThemeManifestSchema>;
export type ResolvedColorTheme = z.infer<typeof ResolvedColorThemeSchema>;
export type VsCodeColorThemeDefinition = z.infer<typeof VsCodeColorThemeDefinitionSchema>;
export type VsCodeIconDefinition = z.infer<typeof VsCodeIconDefinitionSchema>;
export type VsCodeIconThemeDefinition = z.infer<typeof VsCodeIconThemeDefinitionSchema>;
export type ResolveIconInput = z.infer<typeof ResolveIconInputSchema>;
export type ResolveIconsInput = z.infer<typeof ResolveIconsInputSchema>;
export type ResolvedIcon = z.infer<typeof ResolvedIconSchema>;
export type IconThemeResolution = z.infer<typeof IconThemeResolutionSchema>;
