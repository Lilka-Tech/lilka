import { describe, expect, it } from 'bun:test';
import { dispatchMarketInstall, type MarketInstallDispatch } from '@/client/lilka/features/console/views/MarketView/marketInstall.handler';
import type { MarketItem } from '@/client/lilka/features/console/views/MarketView/types';

function marketItem(overrides: Partial<MarketItem>): MarketItem {
  return {
    id: 'item-1',
    sellerId: null,
    sellerName: 'Lilka Marketplace',
    sellerAvatarUrl: null,
    type: 'skill',
    title: 'Item',
    description: 'Item description',
    tags: [],
    price: 0,
    currency: 'usd',
    status: 'published',
    downloadCount: 0,
    createdAt: new Date(0).toISOString(),
    publishedAt: null,
    ...overrides,
  };
}

function createDispatch(overrides: Partial<MarketInstallDispatch> = {}) {
  const calls: string[] = [];
  const dispatch: MarketInstallDispatch = {
    saveAppearanceTheme: async (input) => {
      calls.push(`theme:${input.marketplaceId}:${input.activate ? 'activate' : 'save'}`);
      return { id: 'local-theme-1' };
    },
    saveAppearanceIcon: async (input) => {
      calls.push(`icon:${input.marketplaceId}:${input.activate ? 'activate' : 'save'}`);
      return { id: 'local-icon-1' };
    },
    saveRemoteSkill: async ({ name, files }) => {
      calls.push(`save:${name}:${files.length}`);
    },
    importPackage: async () => {
      calls.push('import');
      return { success: true };
    },
    downloadSkill: async ({ ref }) => ({
      name: `Downloaded ${ref}`,
      description: 'Downloaded skill',
      artifact: { files: [{ path: 'SKILL.md', content: '# Skill' }] },
    }),
    downloadTheme: async ({ marketplaceId }) => ({
      marketplaceId,
      name: 'Dracula',
      description: 'Dark theme',
      tokens: { foreground: '#fff' },
      background: null,
      ui: null,
      editor: null,
      preview: null,
    }),
    downloadIcon: async ({ marketplaceId }) => ({
      marketplaceId,
      name: 'Material Icons',
      description: 'Icons',
      definition: { fileIcons: { '.ts': '_file' } },
      assets: { _file: 'data:image/svg+xml;base64,PHN2Zy8+' },
      fallback: { file: '_file', folder: 'Folder', folderOpen: 'Folder' },
    }),
    downloadAgency: async () => ({
      artifact: {
        packageJson: {
          manifestVersion: '1.0',
          semver: '1.0.0',
          type: 'agent',
          entrypoint: { kind: 'agent', name: 'General Assistant' },
          exportedAt: new Date(),
          agent: {
            name: 'General Assistant',
            description: 'Generic assistant',
            systemPrompt: 'Help users.',
            temperature: 0.7,
            maxTokens: 4096,
            topP: 0.95,
            presencePenalty: null,
            frequencyPenalty: 0,
            modelRef: null,
            toolRefs: [],
            skillRefs: [],
          },
          agents: [],
          skills: [],
          commands: [],
        },
      },
    }),
    ...overrides,
  };
  return { calls, dispatch };
}

describe('marketInstall.handler', () => {
  it('downloads appearance catalog items from API and saves them locally', async () => {
    const { calls, dispatch } = createDispatch();

    await dispatchMarketInstall(marketItem({ type: 'theme', appearanceMarketplaceId: 'openvsx:dracula-theme.dracula' }), dispatch);
    await dispatchMarketInstall(marketItem({ type: 'iconTheme', appearanceMarketplaceId: 'openvsx:PKief.material-icon-theme' }), dispatch);
    await dispatchMarketInstall(marketItem({ type: 'theme', appearanceMarketplaceId: 'openvsx:dracula-theme.dracula', active: true }), dispatch);

    expect(calls).toEqual(['theme:openvsx:dracula-theme.dracula:activate', 'icon:openvsx:PKief.material-icon-theme:activate']);
  });

  it('downloads API skill files and saves them locally', async () => {
    const { calls, dispatch } = createDispatch();

    await dispatchMarketInstall(marketItem({ skillCatalogRef: 'skills-sh:owner/skill' }), dispatch);

    expect(calls).toEqual(['save:Downloaded skills-sh:owner/skill:1']);
  });

  it('throws when API skill download has no files', async () => {
    const { dispatch } = createDispatch({
      downloadSkill: async () => ({
        name: 'Empty',
        description: 'Empty skill',
        artifact: { files: null },
      }),
    });

    await expect(dispatchMarketInstall(marketItem({ skillCatalogRef: 'skills-sh:empty' }), dispatch)).rejects.toThrow('Skill download returned no files.');
  });

  it('imports agency catalog packages locally', async () => {
    const { calls, dispatch } = createDispatch();

    await dispatchMarketInstall(marketItem({ type: 'agent', agencyCatalogId: 'agent-1' }), dispatch);

    expect(calls).toEqual(['import']);
  });

  it('rejects themes that were not fully resolved from the catalog', async () => {
    const { dispatch } = createDispatch({
      downloadTheme: async ({ marketplaceId }) => ({
        marketplaceId,
        name: 'Pending Theme',
        description: 'Pending',
        tokens: { '--lk-catalog-pending': '1' },
        background: null,
        ui: null,
        editor: null,
        preview: null,
      }),
    });

    await expect(dispatchMarketInstall(marketItem({ type: 'theme', appearanceMarketplaceId: 'openvsx:acme.pending' }), dispatch)).rejects.toThrow(
      'Não foi possível baixar o tema',
    );
  });

  it('does not reinstall already installed skills', async () => {
    const { calls, dispatch } = createDispatch();

    await dispatchMarketInstall(marketItem({ skillCatalogRef: 'installed:skill', installed: true }), dispatch);

    expect(calls).toEqual([]);
  });
});
