import { t as uiText } from '@/client/lilka/i18n';
import type {
  AppearanceFileIconName,
  AppearanceIconThemeArtifact,
  AppearanceThemeArtifact,
  ColorThemeManifest,
  IconThemeManifest,
  VsCodeIconThemeDefinition,
} from '@/server/shared/schemas/appearance-schemas';
import { APPEARANCE_FILE_ICON_NAMES } from '@/server/shared/schemas/appearance-schemas';

export type LocalAppearanceTheme = AppearanceThemeArtifact & {
  id: string;
  sourceListingId: string | null;
  createdAt: string;
  updatedAt: string;
  marketplaceId: string | null;
  isActive: boolean;
  backgroundConfig: Record<string, unknown> | null;
  editorConfig: Record<string, unknown> | null;
  uiConfig: Record<string, unknown> | null;
};

export type LocalAppearanceIconTheme = AppearanceIconThemeArtifact & {
  id: string;
  sourceListingId: string | null;
  createdAt: string;
  updatedAt: string;
  marketplaceId: string | null;
  assets: Record<string, string>;
  isActive: boolean;
};

export type ThemeDraft = {
  id: string | null;
  name: string;
  description: string;
  semver: string;
  modeHint: 'dark' | 'light';
  background: string;
  backgroundImage: string;
  backgroundFit: 'cover' | 'contain' | 'auto';
  texture: 'none' | 'grid' | 'dots' | 'diagonal';
  textureOpacity: number;
  panel: string;
  foreground: string;
  accent: string;
  border: string;
  editorSelection: string;
  editorLineHighlight: string;
  editorCursor: string;
  editorSearchMatch: string;
};

export type IconRuleDraft = {
  id: string;
  value: string;
  dataUri: string;
};

export type IconDraft = {
  id: string | null;
  name: string;
  description: string;
  semver: string;
  fileImage: string;
  folderImage: string;
  folderOpenImage: string;
  extensionRules: IconRuleDraft[];
  folderRules: IconRuleDraft[];
};

export const SEMVER_REGEX = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const APPEARANCE_FILE_ICON_NAME_SET = new Set<string>(APPEARANCE_FILE_ICON_NAMES);

export function mapLocalAppearanceThemes(data: unknown): LocalAppearanceTheme[] {
  if (!Array.isArray(data)) return [];
  return data.map(mapLocalAppearanceTheme);
}

export function mapLocalAppearanceIconThemes(data: unknown): LocalAppearanceIconTheme[] {
  if (!Array.isArray(data)) return [];
  return data.map(mapLocalAppearanceIconTheme);
}

export function getActiveThemeId(themes: LocalAppearanceTheme[]): string | undefined {
  return themes.find((theme) => theme.isActive)?.id;
}

export function getActiveIconThemeId(themes: LocalAppearanceIconTheme[]): string | undefined {
  return themes.find((theme) => theme.isActive)?.id;
}

export function mapThemeManifests(themes: LocalAppearanceTheme[]): ColorThemeManifest[] {
  return sortColorThemes(
    themes.map((theme) => ({
      id: theme.id,
      label: theme.name,
      sourceExtensionId: sourceExtensionId(theme.marketplaceId, 'appearance-theme'),
      tokens: theme.tokens,
      preview: theme.preview,
    })),
  );
}

export function mapIconThemeManifests(themes: LocalAppearanceIconTheme[]): IconThemeManifest[] {
  return sortIconThemes(
    themes.map((theme) => ({
      id: theme.id,
      label: theme.name,
      sourceExtensionId: sourceExtensionId(theme.marketplaceId, 'appearance-icon'),
      capabilities: {
        fileIcons: true,
        folderIcons: true,
        svg: Object.values(theme.assets).some((asset) => asset.startsWith('data:image/svg+xml')),
      },
    })),
  );
}

export function sortColorThemes(themes: ColorThemeManifest[]): ColorThemeManifest[] {
  return [...themes].sort(
    (left, right) =>
      sourceRank(left.sourceExtensionId) - sourceRank(right.sourceExtensionId) || left.label.localeCompare(right.label) || left.id.localeCompare(right.id),
  );
}

export function sortIconThemes(themes: IconThemeManifest[]): IconThemeManifest[] {
  return [...themes].sort(
    (left, right) =>
      sourceRank(left.sourceExtensionId) - sourceRank(right.sourceExtensionId) || left.label.localeCompare(right.label) || left.id.localeCompare(right.id),
  );
}

export function sourceLabel(sourceExtensionId: string): string {
  if (sourceExtensionId.startsWith('lilka-local:')) return 'local';
  if (sourceExtensionId === 'lilka.builtin') return 'builtin';
  if (sourceExtensionId.startsWith('lilka-marketplace:')) return 'marketplace';
  if (sourceExtensionId.startsWith('open-vsx.')) return 'open-vsx';
  return sourceExtensionId;
}

export function createThemeDraft(): ThemeDraft {
  return {
    id: null,
    name: uiText('components.custom.theme.6c4ae4'),
    description: uiText('components.local.theme.created.in.console.c45693'),
    semver: '1.0.0',
    modeHint: 'dark',
    background: '#000000',
    backgroundImage: '',
    backgroundFit: 'cover',
    texture: 'none',
    textureOpacity: 0.18,
    panel: '#111111',
    foreground: '#f2f2f2',
    accent: '#cbd500',
    border: '#1f1f1f',
    editorSelection: '#1b1d00',
    editorLineHighlight: '#181818',
    editorCursor: '#cbd500',
    editorSearchMatch: '#cbd500',
  };
}

export function themeDraftFromLocal(theme: LocalAppearanceTheme): ThemeDraft {
  const editorColors = isRecord(theme.editorConfig?.colors) ? theme.editorConfig.colors : {};
  const backgroundTexture = isRecord(theme.backgroundConfig?.texture) ? theme.backgroundConfig.texture : {};
  return {
    id: theme.id,
    name: theme.name,
    description: theme.description ?? '',
    semver: theme.semver,
    modeHint: theme.modeHint ?? 'dark',
    background: safeHex(theme.tokens['--lk-bg'], '#000000'),
    backgroundImage: readOptionalString(theme.backgroundConfig?.image) ?? '',
    backgroundFit: readBackgroundFit(theme.backgroundConfig?.fit),
    texture: readTextureKind(backgroundTexture.type),
    textureOpacity: readNumber(backgroundTexture.opacity, 0.18),
    panel: safeHex(theme.tokens['--lk-panel'], '#111111'),
    foreground: safeHex(theme.tokens['--lk-fg'], '#f2f2f2'),
    accent: safeHex(theme.tokens['--lk-accent'], '#cbd500'),
    border: safeHex(theme.tokens['--lk-border'], '#1f1f1f'),
    editorSelection: safeHex(readOptionalString(editorColors['editor.selectionBackground']), safeHex(theme.tokens['--lk-border'], '#1f1f1f')),
    editorLineHighlight: safeHex(readOptionalString(editorColors['editor.lineHighlightBackground']), safeHex(theme.tokens['--lk-panel'], '#111111')),
    editorCursor: safeHex(readOptionalString(editorColors['editorCursor.foreground']), safeHex(theme.tokens['--lk-fg'], '#f2f2f2')),
    editorSearchMatch: safeHex(readOptionalString(editorColors['editor.findMatchBackground']), safeHex(theme.tokens['--lk-accent'], '#cbd500')),
  };
}

export type AppearanceThemeDraftArtifact = AppearanceThemeArtifact & {
  background: {
    type: 'color';
    value: string;
    image: string | null;
    texture: { type: Exclude<ThemeDraft['texture'], 'none'>; opacity: number; color: string } | null;
    opacity: number;
    fit: ThemeDraft['backgroundFit'];
    repeat: 'no-repeat';
    position: 'center';
  };
  ui: Record<string, unknown>;
  editor: {
    source: 'lilka';
    compatibility: {
      vscodeTheme: boolean;
      openVsx: boolean;
    };
    colors: Record<string, string>;
    tokenColors: [];
  };
};

export function themeDraftToArtifact(draft: ThemeDraft): AppearanceThemeDraftArtifact {
  return {
    manifestVersion: '1.0',
    type: 'theme',
    name: draft.name.trim(),
    description: draft.description.trim(),
    semver: draft.semver.trim(),
    modeHint: draft.modeHint,
    tokens: buildThemeTokens({
      background: draft.background,
      panel: draft.panel,
      foreground: draft.foreground,
      accent: draft.accent,
      border: draft.border,
    }),
    preview: {
      background: draft.background,
      foreground: draft.foreground,
      accent: draft.accent,
    },
    background: {
      type: 'color',
      value: draft.background,
      image: draft.backgroundImage.trim() ? draft.backgroundImage.trim() : null,
      texture: draft.texture === 'none' ? null : { type: draft.texture, opacity: draft.textureOpacity, color: draft.foreground },
      opacity: 1,
      fit: draft.backgroundFit,
      repeat: 'no-repeat',
      position: 'center',
    },
    ui: {
      surface: {
        app: draft.background,
        panel: draft.panel,
        sidebar: mixHex(draft.background, draft.panel, 0.45),
        popover: draft.panel,
      },
      highlight: {
        selection: draft.editorSelection,
        focusRing: draft.accent,
        hover: draft.editorLineHighlight,
        active: draft.border,
      },
    },
    editor: {
      source: 'lilka',
      compatibility: {
        vscodeTheme: true,
        openVsx: true,
      },
      colors: {
        'editor.background': draft.background,
        'editor.foreground': draft.foreground,
        'editor.selectionBackground': draft.editorSelection,
        'editor.lineHighlightBackground': draft.editorLineHighlight,
        'editorCursor.foreground': draft.editorCursor,
        'editor.findMatchBackground': draft.editorSearchMatch,
      },
      tokenColors: [],
    },
  };
}

export function validateThemeArtifact(artifact: AppearanceThemeArtifact): string | null {
  if (!artifact.name) return uiText('console.theme.name.is.required.298bd3');
  if (!artifact.description) return uiText('console.theme.description.is.required.281578');
  if (!SEMVER_REGEX.test(artifact.semver)) return uiText('console.invalid.semver.e.g.1.0.0.9be1ac');
  return null;
}

export function createIconDraft(): IconDraft {
  return {
    id: null,
    name: uiText('console.custom.icons.621893'),
    description: uiText('console.local.icon.theme.created.in.console.ad387b'),
    semver: '1.0.0',
    fileImage: toSvgDataUri(DEFAULT_FILE_SVG),
    folderImage: toSvgDataUri(DEFAULT_FOLDER_SVG),
    folderOpenImage: toSvgDataUri(DEFAULT_FOLDER_OPEN_SVG),
    extensionRules: [createIconRuleDraft('ts', toSvgDataUri(DEFAULT_TYPESCRIPT_SVG)), createIconRuleDraft('json', toSvgDataUri(DEFAULT_JSON_SVG))],
    folderRules: [createIconRuleDraft('src', toSvgDataUri(DEFAULT_SRC_FOLDER_SVG))],
  };
}

export function createIconRuleDraft(value: string, dataUri = toSvgDataUri(DEFAULT_FILE_SVG)): IconRuleDraft {
  return {
    id: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
    value,
    dataUri,
  };
}

export function iconDraftFromLocal(theme: LocalAppearanceIconTheme): IconDraft {
  const definition = theme.definition;
  const definitions = definition?.iconDefinitions ?? {};
  const iconPath = (id: string | undefined, fallback: string) => {
    const value = id ? definitions[id]?.iconPath : null;
    return value?.startsWith('data:image/') ? value : fallback;
  };
  const fileImage = iconPath(definition?.file, toSvgDataUri(DEFAULT_FILE_SVG));
  const folderImage = iconPath(definition?.folder, toSvgDataUri(DEFAULT_FOLDER_SVG));
  const folderOpenImage = iconPath(definition?.folderExpanded, toSvgDataUri(DEFAULT_FOLDER_OPEN_SVG));

  const extensionRules = Object.entries(definition?.fileExtensions ?? {})
    .map(([extension, definitionId]) => {
      const dataUri = definitions[definitionId]?.iconPath;
      return dataUri?.startsWith('data:image/') ? createIconRuleDraft(extension, dataUri) : null;
    })
    .filter((rule): rule is IconRuleDraft => Boolean(rule));
  const folderRules = Object.entries(definition?.folderNames ?? {})
    .map(([folderName, definitionId]) => {
      const dataUri = definitions[definitionId]?.iconPath;
      return dataUri?.startsWith('data:image/') ? createIconRuleDraft(folderName, dataUri) : null;
    })
    .filter((rule): rule is IconRuleDraft => Boolean(rule));

  return {
    id: theme.id,
    name: theme.name,
    description: theme.description ?? '',
    semver: theme.semver,
    fileImage,
    folderImage,
    folderOpenImage,
    extensionRules,
    folderRules,
  };
}

export function iconDraftToArtifact(draft: IconDraft): AppearanceIconThemeArtifact {
  return {
    manifestVersion: '1.0',
    type: 'iconTheme',
    name: draft.name.trim(),
    description: draft.description.trim(),
    semver: draft.semver.trim(),
    fileIcons: {},
    folderIcons: {},
    definition: buildIconThemeDefinition(draft),
    fallback: {
      file: 'File',
      folder: 'Folder',
      folderOpen: 'Folder',
    },
  };
}

export function validateIconArtifact(artifact: AppearanceIconThemeArtifact): string | null {
  if (!artifact.name) return uiText('console.icon.theme.name.is.required.62c92a');
  if (!artifact.description) return uiText('console.icon.theme.description.is.required.ab8aed');
  if (!SEMVER_REGEX.test(artifact.semver)) return uiText('console.invalid.semver.e.g.1.0.0.9be1ac');
  if (!artifact.definition?.file || !artifact.definition.folder) return uiText('console.default.file.and.folder.icons.are.required.0cf4c2');
  return null;
}

export function buildIconThemeDefinition(draft: IconDraft): VsCodeIconThemeDefinition {
  const iconDefinitions: VsCodeIconThemeDefinition['iconDefinitions'] = {
    file: { iconPath: draft.fileImage },
    folder: { iconPath: draft.folderImage },
    folderOpen: { iconPath: draft.folderOpenImage },
  };
  const fileExtensions: Record<string, string> = {};
  const folderNames: Record<string, string> = {};
  const folderNamesExpanded: Record<string, string> = {};

  for (const rule of draft.extensionRules) {
    const extension = normalizeExtension(rule.value);
    if (!extension) continue;
    const id = safeDefinitionId(`ext-${extension}`);
    iconDefinitions[id] = { iconPath: rule.dataUri };
    fileExtensions[extension] = id;
  }

  for (const rule of draft.folderRules) {
    const folderName = normalizeFolderName(rule.value);
    if (!folderName) continue;
    const id = safeDefinitionId(`folder-${folderName}`);
    iconDefinitions[id] = { iconPath: rule.dataUri };
    folderNames[folderName] = id;
    folderNamesExpanded[folderName] = id;
  }

  return {
    iconDefinitions,
    file: 'file',
    folder: 'folder',
    folderExpanded: 'folderOpen',
    fileExtensions,
    fileNames: {},
    folderNames,
    folderNamesExpanded,
    languageIds: {},
    fonts: [],
  };
}

export function normalizeExtension(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^\./, '')
    .replace(/[^a-z0-9._-]/g, '');
}

export function normalizeFolderName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\\/]/g, '')
    .replace(/[^a-z0-9._-]/g, '');
}

export function toSvgDataUri(svg: string): string {
  const trimmed = svg.trim();
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(trimmed)))}`;
}

function mapLocalAppearanceTheme(value: unknown): LocalAppearanceTheme {
  const theme = isRecord(value) ? value : {};
  return {
    manifestVersion: '1.0',
    type: 'theme',
    id: readString(theme.id, ''),
    sourceListingId: readNullableString(theme.sourceListingId),
    createdAt: readString(theme.createdAt, ''),
    updatedAt: readString(theme.updatedAt, ''),
    marketplaceId: readNullableString(theme.marketplaceId),
    isActive: theme.isActive === true,
    backgroundConfig: isRecord(theme.background) ? theme.background : null,
    editorConfig: isRecord(theme.editor) ? theme.editor : null,
    uiConfig: isRecord(theme.ui) ? theme.ui : null,
    name: readString(theme.name, 'Lilka Theme'),
    description: readString(theme.description, ''),
    semver: readString(theme.semver, '1.0.0'),
    modeHint: theme.modeHint === 'light' ? 'light' : 'dark',
    tokens: readStringRecord(theme.tokens),
    preview: isRecord(theme.preview) ? readThemePreview(theme.preview) : undefined,
  };
}

function mapLocalAppearanceIconTheme(value: unknown): LocalAppearanceIconTheme {
  const theme = isRecord(value) ? value : {};
  return {
    manifestVersion: '1.0',
    type: 'iconTheme',
    id: readString(theme.id, ''),
    sourceListingId: readNullableString(theme.sourceListingId),
    createdAt: readString(theme.createdAt, ''),
    updatedAt: readString(theme.updatedAt, ''),
    marketplaceId: readNullableString(theme.marketplaceId),
    assets: readStringRecord(theme.assets),
    isActive: theme.isActive === true,
    name: readString(theme.name, 'Lilka Icons'),
    description: readString(theme.description, ''),
    semver: readString(theme.semver, '1.0.0'),
    fileIcons: readFileIconRecord(theme.fileIcons),
    folderIcons: readFileIconRecord(theme.folderIcons),
    definition: readIconThemeDefinition(theme.definition),
    fallback: readIconFallback(theme.fallback),
  };
}

function readString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function readNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function readStringRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
}

function readFileIconRecord(value: unknown): AppearanceIconThemeArtifact['fileIcons'] {
  if (!isRecord(value)) return {};
  const icons: AppearanceIconThemeArtifact['fileIcons'] = {};
  for (const [key, iconName] of Object.entries(value)) {
    if (isAppearanceFileIconName(iconName)) icons[key] = iconName;
  }
  return icons;
}

function readThemePreview(value: Record<string, unknown>): ColorThemeManifest['preview'] {
  return {
    background: typeof value.background === 'string' ? value.background : undefined,
    foreground: typeof value.foreground === 'string' ? value.foreground : undefined,
    accent: typeof value.accent === 'string' ? value.accent : undefined,
  };
}

function readIconThemeDefinition(value: unknown): VsCodeIconThemeDefinition | undefined {
  if (!isRecord(value)) return undefined;
  return {
    iconDefinitions: readIconDefinitions(value.iconDefinitions),
    file: readOptionalString(value.file),
    folder: readOptionalString(value.folder),
    folderExpanded: readOptionalString(value.folderExpanded),
    fileExtensions: readStringRecord(value.fileExtensions),
    fileNames: readStringRecord(value.fileNames),
    folderNames: readStringRecord(value.folderNames),
    folderNamesExpanded: readStringRecord(value.folderNamesExpanded),
    languageIds: readStringRecord(value.languageIds),
    hidesExplorerArrows: typeof value.hidesExplorerArrows === 'boolean' ? value.hidesExplorerArrows : undefined,
    fonts: readIconFonts(value.fonts),
  };
}

function readIconDefinitions(value: unknown): VsCodeIconThemeDefinition['iconDefinitions'] {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, rawDefinition]) => {
      if (!isRecord(rawDefinition)) return [];
      return [
        [
          key,
          {
            iconPath: readOptionalString(rawDefinition.iconPath),
            fontCharacter: readOptionalString(rawDefinition.fontCharacter),
            fontColor: readOptionalString(rawDefinition.fontColor),
            fontId: readOptionalString(rawDefinition.fontId),
          },
        ],
      ];
    }),
  );
}

function readIconFallback(value: unknown): AppearanceIconThemeArtifact['fallback'] {
  if (!isRecord(value)) {
    return { file: 'File', folder: 'Folder', folderOpen: 'Folder' };
  }
  return {
    file: isAppearanceFileIconName(value.file) ? value.file : 'File',
    folder: isAppearanceFileIconName(value.folder) ? value.folder : 'Folder',
    folderOpen: isAppearanceFileIconName(value.folderOpen) ? value.folderOpen : 'Folder',
  };
}

function readIconFonts(value: unknown): VsCodeIconThemeDefinition['fonts'] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((rawFont): VsCodeIconThemeDefinition['fonts'] => {
    if (!isRecord(rawFont)) return [];
    const src = Array.isArray(rawFont.src)
      ? rawFont.src.flatMap((rawSource) => {
          if (!isRecord(rawSource) || typeof rawSource.path !== 'string' || !rawSource.path.trim()) return [];
          return [
            {
              path: rawSource.path,
              format: readOptionalString(rawSource.format),
            },
          ];
        })
      : [];

    return [
      {
        id: readOptionalString(rawFont.id),
        src,
        weight: readOptionalString(rawFont.weight),
        style: readOptionalString(rawFont.style),
      },
    ];
  });
}

function readOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function readNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function readTextureKind(value: unknown): ThemeDraft['texture'] {
  return value === 'grid' || value === 'dots' || value === 'diagonal' ? value : 'none';
}

function readBackgroundFit(value: unknown): ThemeDraft['backgroundFit'] {
  return value === 'contain' || value === 'auto' ? value : 'cover';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isAppearanceFileIconName(value: unknown): value is AppearanceFileIconName {
  return typeof value === 'string' && APPEARANCE_FILE_ICON_NAME_SET.has(value);
}

function sourceExtensionId(marketplaceId: string | null, localSource: 'appearance-icon' | 'appearance-theme'): string {
  return marketplaceId ? `lilka-marketplace:${marketplaceId}` : `lilka-local:${localSource}`;
}

function sourceRank(sourceExtensionId: string): number {
  if (sourceExtensionId.startsWith('lilka-local:')) return 0;
  if (sourceExtensionId === 'lilka.builtin') return 1;
  if (sourceExtensionId.startsWith('lilka-marketplace:')) return 2;
  return 3;
}

function safeDefinitionId(value: string): string {
  return value.replace(/[^a-z0-9_-]/gi, '-').replace(/-+/g, '-');
}

function safeHex(value: string | undefined, fallback: string): string {
  return value && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

function buildThemeTokens({
  background,
  panel,
  foreground,
  accent,
  border,
}: {
  background: string;
  panel: string;
  foreground: string;
  accent: string;
  border: string;
}) {
  return {
    '--lk-bg': background,
    '--lk-bg-2': mixHex(background, panel, 0.45),
    '--lk-bg-3': panel,
    '--lk-panel': panel,
    '--lk-border': border,
    '--lk-border-strong': mixHex(border, foreground, 0.18),
    '--lk-divider': mixHex(background, border, 0.72),
    '--lk-fg': foreground,
    '--lk-fg-2': mixHex(background, foreground, 0.78),
    '--lk-fg-3': mixHex(background, foreground, 0.58),
    '--lk-fg-4': mixHex(background, foreground, 0.42),
    '--lk-accent': accent,
    '--lk-accent-2': mixHex(accent, foreground, 0.14),
    '--lk-accent-soft': mixHex(background, accent, 0.22),
    '--lk-accent-ring': mixHex(background, accent, 0.34),
    '--lk-ok': '#5fb372',
    '--lk-ok-soft': mixHex(background, '#5fb372', 0.18),
    '--lk-run': '#cbd500',
    '--lk-run-soft': mixHex(background, '#cbd500', 0.18),
    '--lk-err': '#e05252',
    '--lk-err-soft': mixHex(background, '#e05252', 0.18),
    '--lk-info': '#a3b899',
    '--lk-info-soft': mixHex(background, '#a3b899', 0.18),
  };
}

function mixHex(a: string, b: string, amount: number): string {
  const left = hexToRgb(a);
  const right = hexToRgb(b);
  if (!left || !right) return a;
  const mix = (x: number, y: number) => Math.round(x + (y - x) * amount);
  return rgbToHex(mix(left.r, right.r), mix(left.g, right.g), mix(left.b, right.b));
}

function hexToRgb(value: string): { r: number; g: number; b: number } | null {
  const normalized = value.replace('#', '').trim();
  if (!/^[0-9a-f]{6}$/i.test(normalized)) return null;
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

const DEFAULT_FOLDER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#cbd500" d="M6 17a6 6 0 0 1 6-6h14l6 6h20a6 6 0 0 1 6 6v4H6z"/><path fill="#386641" d="M6 25h52v24a6 6 0 0 1-6 6H12a6 6 0 0 1-6-6z"/></svg>`;

const DEFAULT_FOLDER_OPEN_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#cbd500" d="M6 18a6 6 0 0 1 6-6h14l6 6h18a6 6 0 0 1 6 6v3H20l-5 23H6z"/><path fill="#386641" d="M18 27h42l-7 27H11z"/></svg>`;

const DEFAULT_SRC_FOLDER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#5fb372" d="M6 17a6 6 0 0 1 6-6h14l6 6h20a6 6 0 0 1 6 6v4H6z"/><path fill="#386641" d="M6 25h52v24a6 6 0 0 1-6 6H12a6 6 0 0 1-6-6z"/><path fill="#000000" d="m25 42-7-7 7-7 4 4-3 3 3 3zm14 0-4-4 3-3-3-3 4-4 7 7z"/></svg>`;

const DEFAULT_FILE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#f2f2f2" d="M16 6h23l9 9v43H16z"/><path fill="#c8c8c8" d="M39 6v11h9"/></svg>`;

const DEFAULT_TYPESCRIPT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#111111" d="M8 8h48v48H8z"/><path fill="#cbd500" d="M18 25h25v6h-9v21h-7V31h-9z"/></svg>`;

const DEFAULT_JSON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#cbd500" d="M16 6h24l8 8v44H16z"/><path fill="#000000" d="M25 42c-4 0-7-3-7-8s3-8 7-8v5c-1 0-2 1-2 3s1 3 2 3zm14 0v-5c1 0 2-1 2-3s-1-3-2-3v-5c4 0 7 3 7 8s-3 8-7 8z"/></svg>`;
