import { describe, expect, it } from 'bun:test';
import {
  buildIconThemeDefinition,
  getActiveIconThemeId,
  getActiveThemeId,
  iconDraftToArtifact,
  mapIconThemeManifests,
  mapLocalAppearanceIconThemes,
  mapLocalAppearanceThemes,
  mapThemeManifests,
  normalizeExtension,
  normalizeFolderName,
  sourceLabel,
  themeDraftToArtifact,
  validateIconArtifact,
  validateThemeArtifact,
} from '@/client/lilka/features/console/views/AppearanceView/appearanceView.mappers';

describe('appearanceView.mappers', () => {
  it('normalizes local color theme records and maps them to sorted manifests', () => {
    const themes = mapLocalAppearanceThemes([
      {
        id: 'market-theme',
        name: 'Marketplace Theme',
        marketplaceId: 'listing-1',
        semver: '1.2.3',
        modeHint: 'light',
        tokens: { '--lk-bg': '#ffffff', ignored: 42 },
        preview: { background: '#ffffff', foreground: '#111111', accent: '#663399' },
      },
      {
        id: 'local-theme',
        name: 'Local Theme',
        isActive: true,
        tokens: { '--lk-bg': '#282a36' },
      },
    ]);

    expect(getActiveThemeId(themes)).toBe('local-theme');
    expect(themes[0].tokens).toEqual({ '--lk-bg': '#ffffff' });
    expect(themes[0].preview).toEqual({ background: '#ffffff', foreground: '#111111', accent: '#663399' });

    const manifests = mapThemeManifests(themes);

    expect(manifests.map((theme) => theme.id)).toEqual(['local-theme', 'market-theme']);
    expect(manifests.map((theme) => sourceLabel(theme.sourceExtensionId))).toEqual(['local', 'marketplace']);
  });

  it('sorts color themes deterministically when labels and sources match', () => {
    const manifests = mapThemeManifests(
      mapLocalAppearanceThemes([
        { id: 'theme-b', name: 'Shared Label', marketplaceId: 'listing-1', tokens: {} },
        { id: 'theme-a', name: 'Shared Label', marketplaceId: 'listing-2', tokens: {} },
      ]),
    );

    expect(manifests.map((theme) => theme.id)).toEqual(['theme-a', 'theme-b']);
  });

  it('normalizes icon theme records and derives SVG capability from assets', () => {
    const themes = mapLocalAppearanceIconThemes([
      {
        id: 'icon-market',
        name: 'Icon Marketplace',
        marketplaceId: 'icons-1',
        assets: { file: 'data:image/png;base64,a' },
      },
      {
        id: 'icon-local',
        name: 'Icon Local',
        isActive: true,
        assets: { file: 'data:image/svg+xml;base64,a' },
      },
    ]);

    expect(getActiveIconThemeId(themes)).toBe('icon-local');

    const manifests = mapIconThemeManifests(themes);

    expect(manifests.map((theme) => theme.id)).toEqual(['icon-local', 'icon-market']);
    expect(manifests[0].capabilities?.svg).toBe(true);
    expect(manifests[1].capabilities?.svg).toBe(false);
  });

  it('preserves VS Code icon theme definition details and valid fallbacks', () => {
    const [theme] = mapLocalAppearanceIconThemes([
      {
        id: 'icon-font',
        name: 'Font Icons',
        assets: {},
        definition: {
          iconDefinitions: {
            model: { fontCharacter: '\\ea60', fontColor: '#8be9fd', fontId: 'codicons' },
          },
          file: 'model',
          folder: 'folder',
          fileNames: { Dockerfile: 'model' },
          languageIds: { typescript: 'model' },
          hidesExplorerArrows: true,
          fonts: [
            {
              id: 'codicons',
              src: [{ path: './codicon.ttf', format: 'truetype' }],
              weight: 'normal',
              style: 'normal',
            },
          ],
        },
        fallback: {
          file: 'Code',
          folder: 'Layers',
          folderOpen: 'Sparkles',
        },
      },
    ]);

    expect(theme.definition?.fileNames).toEqual({ Dockerfile: 'model' });
    expect(theme.definition?.languageIds).toEqual({ typescript: 'model' });
    expect(theme.definition?.fonts).toEqual([
      {
        id: 'codicons',
        src: [{ path: './codicon.ttf', format: 'truetype' }],
        weight: 'normal',
        style: 'normal',
      },
    ]);
    expect(theme.fallback).toEqual({
      file: 'Code',
      folder: 'Layers',
      folderOpen: 'Sparkles',
    });
  });

  it('builds theme artifacts from drafts with validation and token derivation', () => {
    const artifact = themeDraftToArtifact({
      id: null,
      name: '  Night Theme  ',
      description: '  Dark theme  ',
      semver: '1.0.0',
      modeHint: 'dark',
      background: '#101010',
      backgroundImage: 'https://example.com/noise.png',
      backgroundFit: 'cover',
      texture: 'grid',
      textureOpacity: 0.24,
      panel: '#202020',
      foreground: '#f0f0f0',
      accent: '#55aaff',
      border: '#303030',
      editorSelection: '#303030',
      editorLineHighlight: '#202020',
      editorCursor: '#f0f0f0',
      editorSearchMatch: '#55aaff',
    });

    expect(artifact.name).toBe('Night Theme');
    expect(artifact.tokens['--lk-bg']).toBe('#101010');
    expect(artifact.tokens['--lk-panel']).toBe('#202020');
    expect(artifact.background.texture).toEqual({ type: 'grid', opacity: 0.24, color: '#f0f0f0' });
    expect(artifact.editor.colors['editor.selectionBackground']).toBe('#303030');
    expect(validateThemeArtifact(artifact)).toBeNull();
    expect(validateThemeArtifact({ ...artifact, semver: 'latest' })).toBe('Semver inválido (ex.: 1.0.0).');
  });

  it('normalizes icon draft rules into a VS Code icon definition', () => {
    expect(normalizeExtension(' .TSX! ')).toBe('tsx');
    expect(normalizeFolderName('src/components')).toBe('srccomponents');

    const definition = buildIconThemeDefinition({
      id: null,
      name: 'Icons',
      description: 'Icon theme',
      semver: '1.0.0',
      fileImage: 'data:image/svg+xml;base64,file',
      folderImage: 'data:image/svg+xml;base64,folder',
      folderOpenImage: 'data:image/svg+xml;base64,folder-open',
      extensionRules: [{ id: 'rule-1', value: '.TSX!', dataUri: 'data:image/svg+xml;base64,tsx' }],
      folderRules: [{ id: 'rule-2', value: 'src/components', dataUri: 'data:image/svg+xml;base64,src' }],
    });

    expect(definition.fileExtensions).toEqual({ tsx: 'ext-tsx' });
    expect(definition.folderNames).toEqual({ srccomponents: 'folder-srccomponents' });
    expect(definition.iconDefinitions['ext-tsx']?.iconPath).toBe('data:image/svg+xml;base64,tsx');

    const artifact = iconDraftToArtifact({
      id: null,
      name: ' Icons ',
      description: ' Icon theme ',
      semver: '1.0.0',
      fileImage: 'data:image/svg+xml;base64,file',
      folderImage: 'data:image/svg+xml;base64,folder',
      folderOpenImage: 'data:image/svg+xml;base64,folder-open',
      extensionRules: [],
      folderRules: [],
    });

    expect(artifact.name).toBe('Icons');
    expect(validateIconArtifact(artifact)).toBeNull();
    expect(validateIconArtifact({ ...artifact, description: '' })).toBe('Descrição do tema de ícones é obrigatória.');
  });
});
