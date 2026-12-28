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
    installDotAgentsHook: async ({ name }) => {
      calls.push(`hook:${name}`);
      return { name };
    },
    installCatalogSkill: async ({ ref }) => {
      calls.push(`install:${ref}`);
      return { success: true, skillId: 'local-skill-1' };
    },
    downloadPackage: async ({ id }) => ({
      packageJson:
        id === 'skill-1'
          ? { type: 'skill', version: '1.0.0', name: 'TDD', description: 'Test first', files: [{ path: 'SKILL.md', content: '# TDD' }] }
          : id === 'hook-1'
            ? {
                type: 'hook',
                version: '1.0.0',
                name: 'Guard',
                yaml: 'schema: 1\nname: guard\nevent: user_message_before\nsteps:\n  - action:\n      kind: command\n      argv: [bun, run, guard]\n',
              }
            : id === 'theme-1'
              ? {
                  type: 'theme',
                  version: '1.0.0',
                  name: 'Dracula',
                  description: 'Dark theme',
                  tokens: { foreground: '#fff' },
                  background: { type: 'color', value: '#121214' },
                  ui: null,
                  editor: null,
                  preview: null,
                }
              : id === 'icon-1'
                ? {
                    type: 'iconTheme',
                    version: '1.0.0',
                    name: 'Material Icons',
                    description: 'Icons',
                    definition: { fileIcons: { '.ts': '_file' } },
                    assets: { _file: 'data:image/svg+xml;base64,PHN2Zy8+' },
                    fallback: { file: '_file', folder: 'Folder', folderOpen: 'Folder' },
                  }
                : {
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
    }),
    ...overrides,
  };
  return { calls, dispatch };
}

describe('marketInstall.handler', () => {
  it('downloads signed Git appearance packages and preserves their backgrounds', async () => {
    const { calls, dispatch } = createDispatch();

    await dispatchMarketInstall(marketItem({ type: 'theme', marketplaceCatalogId: 'theme-1', marketplaceCatalogVersion: '1.0.0' }), dispatch);
    await dispatchMarketInstall(marketItem({ type: 'iconTheme', marketplaceCatalogId: 'icon-1', marketplaceCatalogVersion: '1.0.0' }), dispatch);
    await dispatchMarketInstall(marketItem({ type: 'theme', marketplaceCatalogId: 'theme-1', marketplaceCatalogVersion: '1.0.0', active: true }), dispatch);

    expect(calls).toEqual(['theme:theme-1:activate', 'icon:icon-1:activate']);
  });

  it('installs hook packages into the selected project .agents/hooks directory', async () => {
    const { calls, dispatch } = createDispatch({ projectId: 'project-1' });

    await dispatchMarketInstall(marketItem({ type: 'hook', marketplaceCatalogId: 'hook-1', marketplaceCatalogVersion: '1.0.0' }), dispatch);

    expect(calls).toEqual(['hook:guard.yaml']);
  });

  it('requires a project before installing a hook package', async () => {
    const { dispatch } = createDispatch();

    await expect(
      dispatchMarketInstall(marketItem({ type: 'hook', marketplaceCatalogId: 'hook-1', marketplaceCatalogVersion: '1.0.0' }), dispatch),
    ).rejects.toThrow('project');
  });

  it('installs Git catalog skills through the local server', async () => {
    const { calls, dispatch } = createDispatch();

    await dispatchMarketInstall(marketItem({ skillCatalogRef: 'skills-sh:owner/skill' }), dispatch);

    expect(calls).toEqual(['install:skills-sh:owner/skill']);
  });

  it('downloads official marketplace skills by pinned digest before saving them', async () => {
    const { calls, dispatch } = createDispatch();
    await dispatchMarketInstall(
      marketItem({ type: 'skill', marketplaceCatalogId: 'skill-1', marketplaceCatalogVersion: '1.0.0', skillCatalogRef: 'marketplace:skill-1@1.0.0' }),
      dispatch,
    );
    expect(calls).toEqual(['save:TDD:1']);
  });

  it('throws when the local catalog cannot install a skill', async () => {
    const { dispatch } = createDispatch({
      installCatalogSkill: async () => ({ success: false, skillId: null }),
    });

    await expect(dispatchMarketInstall(marketItem({ skillCatalogRef: 'skills-sh:empty' }), dispatch)).rejects.toThrow(
      'Skill download returned no installable package.',
    );
  });

  it('imports agency catalog packages locally', async () => {
    const { calls, dispatch } = createDispatch();

    await dispatchMarketInstall(marketItem({ type: 'agent', marketplaceCatalogId: 'agent-1', marketplaceCatalogVersion: '1.0.0' }), dispatch);

    expect(calls).toEqual(['import']);
  });

  it('rejects themes that were not fully resolved from the catalog', async () => {
    const { dispatch } = createDispatch({
      downloadPackage: async () => ({ packageJson: { name: 'Pending Theme', tokens: { '--lk-catalog-pending': '1' } } }),
    });

    await expect(
      dispatchMarketInstall(marketItem({ type: 'theme', marketplaceCatalogId: 'pending', marketplaceCatalogVersion: '1.0.0' }), dispatch),
    ).rejects.toThrow('Could not download the theme');
  });

  it('does not reinstall already installed skills', async () => {
    const { calls, dispatch } = createDispatch();

    await dispatchMarketInstall(marketItem({ skillCatalogRef: 'installed:skill', installed: true }), dispatch);

    expect(calls).toEqual([]);
  });
});

describe('paid package installation transport', () => {
  it('downloads and completes an owned paid ticket using valid JSON request bodies', async () => {
    const { installPaidMarketplaceTool } = await import('@/client/lilka/features/console/views/MarketView/paidMarketplace.handler');
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    zip.file('tool.json', JSON.stringify({ artifact: { type: 'tool', ref: 'tool:owned', version: '1.0.0' } }));
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((x) => x.toString(16).padStart(2, '0')).join('');
    let completed = false;
    const saved: unknown[] = [];
    const originalStorage = globalThis.localStorage;
    globalThis.localStorage = { removeItem: () => undefined } as Storage;
    const server = Bun.serve({
      port: 0,
      async fetch(request) {
        const path = new URL(request.url).pathname;
        if (request.method === 'POST') {
          try {
            await request.json();
          } catch {
            return Response.json({ message: 'JSON body is required' }, { status: 400 });
          }
        }
        if (path.endsWith('/purchases')) return Response.json([{ id: 'owned-order', listingVersionId: 'owned-listing', status: 'paid' }]);
        if (path.endsWith('/download-ticket')) return Response.json({ ticketId: 'owned-ticket', token: 'owned-token' });
        if (path.endsWith('/redeem')) return Response.json({ url: new URL('/archive', request.url).href, digest });
        if (path.endsWith('/archive')) return new Response(bytes);
        if (path.endsWith('/complete')) {
          completed = true;
          return Response.json({ success: true });
        }
        return new Response(null, { status: 404 });
      },
    });
    try {
      const result = await installPaidMarketplaceTool({
        item: marketItem({ type: 'tool', paidListingVersionId: 'owned-listing', paidDigest: digest }),
        projectId: 'owned-destination',
        request: async (path, init) => {
          const response = await fetch(`http://127.0.0.1:${server.port}${path}`, {
            ...init,
            headers: { 'content-type': 'application/json' },
            signal: AbortSignal.timeout(5000),
          });
          const body = await response.json();
          if (!response.ok) throw new Error(body.message);
          return body;
        },
        saveTool: async (input) => {
          saved.push(input);
        },
        savePack: async () => {
          throw new Error('Unexpected pack');
        },
      });
      expect(result).toBe('installed');
      expect(completed).toBe(true);
      expect(saved).toEqual([
        {
          projectId: 'owned-destination',
          approve: false,
          artifact: { type: 'tool', ref: 'tool:owned', version: '1.0.0', source: { type: 'marketplace', catalog: 'paid', listingId: 'owned-listing', digest } },
        },
      ]);
    } finally {
      server.stop(true);
      if (originalStorage === undefined) delete (globalThis as any).localStorage;
      else globalThis.localStorage = originalStorage;
    }
  });
});

it('updates active appearances when another version is selected, but skips the same active version', async () => {
  for (const [type, id] of [
    ['theme', 'theme-1'],
    ['iconTheme', 'icon-1'],
  ] as const) {
    const { calls, dispatch } = createDispatch();
    const item = marketItem({ type, marketplaceCatalogId: id, marketplaceCatalogVersion: '2.0.0', active: true, versionChangeAvailable: true });
    await dispatchMarketInstall(item, dispatch);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain(`${id}:activate`);
    await dispatchMarketInstall({ ...item, versionChangeAvailable: false }, dispatch);
    expect(calls).toHaveLength(1);
  }
});

it('installs official hook packs into global or project scope with optional agent binding', async () => {
  const recorded: Array<Record<string, unknown>> = [];
  const { dispatch } = createDispatch({
    installOfficialHookPack: async (input) => {
      recorded.push(input);
      return { pack: { slug: input.packSlug }, boundAgent: input.agentName ?? null };
    },
    projectId: null,
  });

  await dispatchMarketInstall(marketItem({ type: 'hook', officialHookPackSlug: 'codex', title: 'Codex' }), dispatch);
  expect(recorded[0]).toEqual({ packSlug: 'codex', scope: 'user', projectId: null });

  await dispatchMarketInstall(marketItem({ type: 'hook', officialHookPackSlug: 'claude-code', title: 'Claude Code' }), {
    ...dispatch,
    projectId: 'proj-42',
    agentName: 'coder',
  });
  expect(recorded[1]).toEqual({ packSlug: 'claude-code', scope: 'project', projectId: 'proj-42', agentName: 'coder' });
});

it('installs Open VSX themes and icon themes directly via the local server adapter', async () => {
  const installed: Array<Record<string, unknown>> = [];
  const { dispatch } = createDispatch({
    installOpenVsxAppearance: async (input) => {
      installed.push(input);
      return { id: `saved-${input.type}` };
    },
  });

  await dispatchMarketInstall(
    marketItem({
      type: 'theme',
      openVsxId: 'open-vsx.enkia.tokyo-night',
      marketplaceCatalogId: 'open-vsx.enkia.tokyo-night',
      marketplaceCatalogVersion: '1.1.2',
    }),
    dispatch,
  );
  await dispatchMarketInstall(
    marketItem({
      type: 'iconTheme',
      openVsxId: 'open-vsx.PKief.material-icon-theme',
      marketplaceCatalogId: 'open-vsx.PKief.material-icon-theme',
      marketplaceCatalogVersion: '5.41.0',
    }),
    dispatch,
  );
  await dispatchMarketInstall(
    marketItem({
      type: 'theme',
      openVsxId: 'open-vsx.enkia.tokyo-night',
      marketplaceCatalogId: 'open-vsx.enkia.tokyo-night',
      marketplaceCatalogVersion: '1.1.2',
      active: true,
    }),
    dispatch,
  );

  expect(installed).toEqual([
    { id: 'open-vsx.enkia.tokyo-night', type: 'theme', version: '1.1.2', activate: true },
    { id: 'open-vsx.PKief.material-icon-theme', type: 'iconTheme', version: '5.41.0', activate: true },
  ]);
});
