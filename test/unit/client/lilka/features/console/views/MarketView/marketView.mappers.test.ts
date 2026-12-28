import { describe, expect, it } from 'bun:test';
import {
  buildMarketItems,
  filterMarketItemsByCategory,
  filterMarketItemsByQuickFilter,
  filterMarketItemsBySearch,
  filterMarketItemsByTab,
  marketplaceArtifactKey,
  mergeOpenVsxAppearanceItems,
  sortMarketItems,
  toGitMarketplaceItems,
  toOfficialHookPackItems,
  toOpenVsxAppearanceMarketItems,
} from '@/client/lilka/features/console/views/MarketView/marketView.mappers';

describe('marketView mappers', () => {
  it('allows reinstall after native plugin removal even when its audit ledger remains', () => {
    const entry = {
      id: 'owner/plugin',
      name: 'Plugin',
      description: 'Fixture',
      type: 'plugin' as const,
      version: '1.0.0',
      digest: 'sha256:abc',
      tags: [],
      downloads: 0,
      publishedAt: '2026-09-09T00:00:00Z',
    };
    const local = {
      installedThemeMarketplaceIds: new Set<string>(),
      installedIconMarketplaceIds: new Set<string>(),
      installedSkillRefs: new Set<string>(),
      activeThemeMarketplaceId: null,
      activeIconMarketplaceId: null,
      installedArtifacts: new Set([marketplaceArtifactKey('public', entry.id, entry.version, entry.digest)]),
      installedPluginCatalogRefs: new Set<string>(),
    };
    expect(toGitMarketplaceItems([entry], local)[0].installed).toBe(false);
    local.installedPluginCatalogRefs.add(`${entry.id}@${entry.version}`);
    expect(toGitMarketplaceItems([entry], local)[0].installed).toBe(true);
  });
  it('builds marketplace items from API catalog sources only', () => {
    const items = buildMarketItems({
      agencyEntries: [
        {
          id: 'agency-1',
          ref: 'agent:lilka/general-assistant',
          name: 'General Assistant',
          description: 'Generic assistant',
          type: 'agent',
          downloadCount: 3,
          tags: ['starter'],
          publisherId: 'lilka',
          price: 0,
          currency: 'USD',
          status: 'published',
        },
      ],
      skills: [
        {
          ref: 'skills-sh:owner/skill',
          name: 'Plan Skill',
          description: 'Planning helper',
          source: 'skills-sh',
          publisherId: 'skills-sh',
          downloadCount: 8,
          status: 'published',
        },
      ],
      themeEntries: [
        {
          marketplaceId: 'openvsx:dracula-theme.dracula',
          name: 'Dracula',
          description: 'Dark theme',
          source: 'openvsx',
          publisherId: 'openvsx',
          downloadCount: 12,
          status: 'published',
          publishedAt: '2024-01-01T00:00:00.000Z',
        },
      ],
      iconEntries: [
        {
          marketplaceId: 'openvsx:PKief.material-icon-theme',
          name: 'Material Icon Theme',
          description: 'Material icons',
          source: 'openvsx',
          publisherId: 'openvsx',
          downloadCount: 20,
          status: 'published',
          publishedAt: '2024-01-01T00:00:00.000Z',
        },
      ],
      localInstallState: {
        installedSkillRefs: new Set<string>(),
        installedThemeMarketplaceIds: new Set(['openvsx:dracula-theme.dracula']),
        installedIconMarketplaceIds: new Set<string>(),
        activeThemeMarketplaceId: 'openvsx:dracula-theme.dracula',
        activeIconMarketplaceId: null,
      },
      agencyEnabled: true,
      skillsEnabled: true,
      themesEnabled: true,
      iconsEnabled: true,
      skillsError: false,
      themesError: false,
      iconsError: false,
      filter: 'all',
      search: '',
      sort: 'recent',
    });

    expect(items).toHaveLength(4);
    expect(items.find((item) => item.type === 'agent')?.sourceLabel).toBe('Lilka');
    expect(items.find((item) => item.type === 'skill')?.sourceLabel).toBe('skills.sh');
    expect(items.find((item) => item.type === 'theme')?.installed).toBe(true);
    expect(items.find((item) => item.type === 'theme')?.active).toBe(true);
  });

  it('ignores agency entries when the agency catalog tab is disabled', () => {
    const items = buildMarketItems({
      agencyEntries: [
        {
          id: 'agency-1',
          ref: 'agent:lilka/general-assistant',
          name: 'General Assistant',
          description: 'Generic assistant',
          type: 'agent',
          downloadCount: 3,
          tags: ['starter'],
          publisherId: 'lilka',
          price: 0,
          currency: 'USD',
          status: 'published',
        },
      ],
      skills: [
        {
          ref: 'skills-sh:owner/skill',
          name: 'Plan Skill',
          description: 'Planning helper',
          source: 'skills-sh',
          publisherId: 'skills-sh',
          downloadCount: 8,
          status: 'published',
        },
      ],
      themeEntries: [],
      iconEntries: [],
      localInstallState: {
        installedSkillRefs: new Set<string>(),
        installedThemeMarketplaceIds: new Set<string>(),
        installedIconMarketplaceIds: new Set<string>(),
        activeThemeMarketplaceId: null,
        activeIconMarketplaceId: null,
      },
      agencyEnabled: false,
      skillsEnabled: true,
      themesEnabled: false,
      iconsEnabled: false,
      skillsError: false,
      themesError: false,
      iconsError: false,
      filter: 'skill',
      search: '',
      sort: 'recent',
    });

    expect(items).toHaveLength(1);
    expect(items[0]?.type).toBe('skill');
    expect(items.some((item) => item.type === 'agent')).toBe(false);
  });

  it('filters marketplace items by active tab', () => {
    const items = filterMarketItemsByTab(
      [
        { id: '1', type: 'agent', title: 'Agent', description: '', tags: [] } as any,
        { id: '2', type: 'theme', title: 'Theme', description: '', tags: [] } as any,
        { id: '3', type: 'iconTheme', title: 'Icons', description: '', tags: [] } as any,
      ],
      'theme',
    );

    expect(items).toHaveLength(1);
    expect(items[0]?.type).toBe('theme');
  });

  it('reconciles public tools and plugins with their persisted marketplace provenance', () => {
    const toolKey = marketplaceArtifactKey('public', 'tool:lilka/echo', '1.0.0', 'abc');
    const items = toGitMarketplaceItems(
      [
        {
          id: 'tool:lilka/echo',
          name: 'Echo',
          description: 'Echo tool',
          type: 'tool',
          version: '1.0.0',
          downloads: 1,
          tags: [],
          publishedAt: '2026-01-01T00:00:00.000Z',
          digest: 'sha256:abc',
        },
        {
          id: 'plugin:lilka/review',
          name: 'Review',
          description: 'Review plugin',
          type: 'plugin',
          version: '2.0.0',
          downloads: 1,
          tags: [],
          publishedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      {
        installedSkillRefs: new Set(),
        installedThemeMarketplaceIds: new Set(),
        installedIconMarketplaceIds: new Set(),
        activeThemeMarketplaceId: null,
        activeIconMarketplaceId: null,
        installedToolArtifacts: new Set([toolKey]),
        installedPluginCatalogRefs: new Set(['plugin:lilka/review@2.0.0']),
        removalTargets: new Map([
          [toolKey, { kind: 'tool', projectId: 'project-1', ref: 'tool:lilka/echo' }],
          ['plugin:plugin:lilka/review@2.0.0', { kind: 'plugin', pluginId: 'plugin-1' }],
        ]),
      },
    );

    expect(items.every((item) => item.installed)).toBe(true);
    expect(items.every((item) => item.removalTarget)).toBe(true);
  });

  it('offers a safe version change when a different exact artifact version is installed', () => {
    const current = marketplaceArtifactKey('public', 'skill:lilka/plan', '1.0.0', 'old');
    const [item] = toGitMarketplaceItems(
      [
        {
          id: 'skill:lilka/plan',
          name: 'Plan',
          description: 'Planning skill',
          type: 'skill',
          version: '2.0.0',
          digest: 'sha256:new',
          downloads: 1,
          tags: [],
          publishedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      {
        installedSkillRefs: new Set(),
        installedThemeMarketplaceIds: new Set(),
        installedIconMarketplaceIds: new Set(),
        activeThemeMarketplaceId: null,
        activeIconMarketplaceId: null,
        installedArtifacts: new Set([current]),
      },
    );

    expect(item?.installed).toBe(false);
    expect(item?.versionChangeAvailable).toBe(true);
  });

  it('prefers icon catalog items when OpenVSX returns the same marketplace id as a theme and icon', () => {
    const items = buildMarketItems({
      agencyEntries: [],
      skills: [],
      themeEntries: [
        {
          marketplaceId: 'openvsx:castrogusttavo.symbols',
          name: 'Symbols',
          description: 'A simple file icon theme for VS Code',
          source: 'openvsx',
          publisherId: 'openvsx',
          downloadCount: 10,
          status: 'published',
          publishedAt: '2024-01-01T00:00:00.000Z',
        },
      ],
      iconEntries: [
        {
          marketplaceId: 'openvsx:castrogusttavo.symbols',
          name: 'Symbols',
          description: 'A simple file icon theme for VS Code',
          source: 'openvsx',
          publisherId: 'openvsx',
          downloadCount: 10,
          status: 'published',
          publishedAt: '2024-01-01T00:00:00.000Z',
        },
      ],
      localInstallState: {
        installedSkillRefs: new Set<string>(),
        installedThemeMarketplaceIds: new Set<string>(),
        installedIconMarketplaceIds: new Set<string>(),
        activeThemeMarketplaceId: null,
        activeIconMarketplaceId: null,
      },
      agencyEnabled: false,
      skillsEnabled: false,
      themesEnabled: true,
      iconsEnabled: true,
      skillsError: false,
      themesError: false,
      iconsError: false,
      filter: 'all',
      search: '',
      sort: 'recent',
    });

    expect(items).toHaveLength(1);
    expect(items[0]?.type).toBe('iconTheme');
    expect(items[0]?.appearanceMarketplaceId).toBe('openvsx:castrogusttavo.symbols');
  });

  it('matches search text against tags', () => {
    const items = buildMarketItems({
      agencyEntries: [],
      skills: [
        {
          ref: 'skills-sh:owner/plan',
          name: 'Plan',
          description: 'Helper',
          source: 'skills-sh',
          publisherId: 'skills-sh',
          downloadCount: 1,
          status: 'published',
        },
      ],
      themeEntries: [],
      iconEntries: [],
      localInstallState: {
        installedSkillRefs: new Set<string>(),
        installedThemeMarketplaceIds: new Set<string>(),
        installedIconMarketplaceIds: new Set<string>(),
        activeThemeMarketplaceId: null,
        activeIconMarketplaceId: null,
      },
      agencyEnabled: false,
      skillsEnabled: true,
      themesEnabled: false,
      iconsEnabled: false,
      skillsError: false,
      themesError: false,
      iconsError: false,
      filter: 'skill',
      search: 'skills.sh',
      sort: 'recent',
    });

    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe('Plan');
  });
});

describe('search across merged marketplace sources', () => {
  it('filters paid and cached results by title, description and tags on every query', () => {
    const items = [
      { id: 'paid-tool', title: 'tool:owned/report', description: 'Generate documents', tags: ['Finance'] },
      { id: 'paid-pack', title: 'pack:owned/report', description: 'Run a workflow', tags: ['bundle'] },
      { id: 'cached-skill', title: 'Planning skill', description: 'Plan milestones', tags: ['planning'] },
    ] as Parameters<typeof filterMarketItemsBySearch>[0];
    expect(filterMarketItemsBySearch(items, ' TOOL:owned/report ').map((item) => item.id)).toEqual(['paid-tool']);
    expect(filterMarketItemsBySearch(items, 'documents').map((item) => item.id)).toEqual(['paid-tool']);
    expect(filterMarketItemsBySearch(items, 'finance').map((item) => item.id)).toEqual(['paid-tool']);
    expect(filterMarketItemsBySearch(items, 'owned-no-match')).toEqual([]);
    expect(filterMarketItemsBySearch(items, '   ')).toBe(items);
    expect(filterMarketItemsBySearch(items, 'planning').map((item) => item.id)).toEqual(['cached-skill']);
    expect(items).toHaveLength(3);
  });
});

it('uses recorded versions over legacy appearance IDs and permits line updates', () => {
  for (const type of ['theme', 'iconTheme', 'line'] as const) {
    const entry = {
      id: 'owner/item',
      name: 'Item',
      description: '',
      type,
      version: '2.0.0',
      digest: 'sha256:new',
      downloads: 0,
      tags: [],
      publishedAt: '',
      source: { kind: 'github', owner: 'Author', repo: 'packages', ref: 'a'.repeat(40), path: 'item' },
    };
    const local = {
      installedSkillRefs: new Set<string>(),
      installedThemeMarketplaceIds: new Set([entry.id]),
      installedIconMarketplaceIds: new Set([entry.id]),
      activeThemeMarketplaceId: entry.id,
      activeIconMarketplaceId: entry.id,
      installedArtifacts: new Set([marketplaceArtifactKey('public', entry.id, '1.0.0', 'old')]),
    };
    const [next] = toGitMarketplaceItems([entry], local);
    expect(next).toMatchObject({ installed: false, active: false, versionChangeAvailable: true, sellerName: 'Author' });
    local.installedArtifacts = new Set([marketplaceArtifactKey('public', entry.id, '2.0.0', 'new')]);
    expect(toGitMarketplaceItems([entry], local)[0]).toMatchObject({ installed: true, active: type !== 'line', versionChangeAvailable: false });
    if (type !== 'line')
      expect(toGitMarketplaceItems([entry], { ...local, installedArtifacts: new Set() })[0]).toMatchObject({ installed: true, active: true });
  }
});

it.each(['theme', 'iconTheme'] as const)('uses persisted %s marketplace identity for removal, never its display name', (kind) => {
  const target = { kind, id: 'local-owned-id', marketplaceId: 'catalog-owned' };
  const items = toGitMarketplaceItems(
    [
      {
        id: 'catalog-owned',
        name: 'Shared name',
        tags: [],
        description: '',
        type: kind,
        version: '1.0.0',
        digest: 'abc',
        source: { kind: 'github', owner: 'owner', repo: 'repo', ref: 'sha', path: 'theme' },
      },
    ] as never,
    {
      installedThemeMarketplaceIds: new Set(['catalog-owned']),
      installedIconMarketplaceIds: new Set(['catalog-owned']),
      installedSkillRefs: new Set(),
      activeThemeMarketplaceId: null,
      activeIconMarketplaceId: null,
      removalTargets: new Map([[`${kind}:catalog-owned`, target]]),
    },
  );
  expect(items[0]?.removalTarget).toEqual(target);
});

describe('scope-aware installed filtering, quick filters, and name sort', () => {
  it('reflects active scope for official hook packs and hides appearance items from project Installed view', () => {
    const hookEntry = {
      slug: 'claude-code',
      name: 'Claude Code',
      description: 'Hooks',
      version: '1.0.0',
      publisher: 'Lilka Official',
      tags: ['official'],
      publishedAt: '2026-12-15T00:00:00.000Z',
      hooks: [],
      installedInUser: true,
      installedInProject: false,
    };

    const [userHook] = toOfficialHookPackItems([hookEntry], { kind: 'user' });
    const [projectHook] = toOfficialHookPackItems([hookEntry], { kind: 'project', projectId: 'proj-1' });
    expect(userHook?.installed).toBe(true);
    expect(userHook?.installedScopes).toEqual(['user']);
    expect(projectHook?.installed).toBe(false);
    expect(projectHook?.installedScopes).toEqual(['user']);

    const installedTheme = {
      id: 'theme-1',
      type: 'theme' as const,
      title: 'Dracula',
      description: '',
      tags: [],
      installed: true,
      active: true,
      origin: 'official' as const,
    } as any;

    expect(filterMarketItemsByCategory([userHook!, installedTheme], 'installed', 'user')).toHaveLength(2);
    expect(filterMarketItemsByCategory([projectHook!, installedTheme], 'installed', 'project')).toEqual([]);
  });

  it('filters by quick filter (All | Official | Installed) and sorts alphabetically by Name', () => {
    const items = [
      {
        id: '2',
        type: 'skill',
        title: 'Zeta',
        description: '',
        tags: [],
        origin: 'community',
        installed: false,
        createdAt: '2026-01-02T00:00:00Z',
        publishedAt: '2026-01-02T00:00:00Z',
        downloadCount: 0,
      },
      {
        id: '1',
        type: 'agent',
        title: 'Alpha',
        description: '',
        tags: [],
        origin: 'official',
        installed: true,
        createdAt: '2026-01-01T00:00:00Z',
        publishedAt: '2026-01-01T00:00:00Z',
        downloadCount: 0,
      },
    ] as any;

    expect(filterMarketItemsByQuickFilter(items, 'official').map((i) => i.id)).toEqual(['1']);
    expect(filterMarketItemsByQuickFilter(items, 'installed').map((i) => i.id)).toEqual(['1']);
    expect(sortMarketItems(items, 'name').map((i) => i.title)).toEqual(['Alpha', 'Zeta']);
    expect(sortMarketItems(items, 'recent').map((i) => i.title)).toEqual(['Zeta', 'Alpha']);
  });
});

describe('Open VSX appearance merging and multi-token search', () => {
  it('merges Open VSX themes and icon themes while deduplicating curated Lilka catalog entries', () => {
    const local = {
      installedSkillRefs: new Set<string>(),
      installedThemeMarketplaceIds: new Set(['open-vsx.enkia.tokyo-night']),
      installedIconMarketplaceIds: new Set<string>(),
      activeThemeMarketplaceId: 'open-vsx.enkia.tokyo-night',
      activeIconMarketplaceId: null,
      removalTargets: new Map([
        ['theme:open-vsx.enkia.tokyo-night', { kind: 'theme' as const, id: 'local-tokyo', marketplaceId: 'open-vsx.enkia.tokyo-night' }],
      ]),
    };

    const lilkaItems = toGitMarketplaceItems(
      [
        {
          id: 'dracula',
          name: 'Dracula',
          description: 'Curated Dracula theme',
          type: 'theme',
          version: '1.0.0',
          downloads: 100,
          tags: ['theme'],
          publishedAt: '2026-01-01T00:00:00Z',
        },
      ],
      local,
    );

    const openVsxItems = toOpenVsxAppearanceMarketItems(
      [
        {
          id: 'open-vsx.dracula-theme.theme-dracula',
          extensionId: 'dracula-theme.theme-dracula',
          type: 'theme',
          name: 'Dracula',
          description: 'Duplicate Dracula from Open VSX',
          version: '2.25.0',
          publisher: 'dracula-theme',
          downloads: 5000,
          publishedAt: '2026-01-02T00:00:00Z',
          tags: ['open-vsx', 'vscode', 'theme'],
          iconUrl: null,
        },
        {
          id: 'open-vsx.enkia.tokyo-night',
          extensionId: 'enkia.tokyo-night',
          type: 'theme',
          name: 'Tokyo Night',
          description: 'Downtown Tokyo theme',
          version: '1.1.2',
          publisher: 'enkia',
          downloads: 190000,
          publishedAt: '2026-02-06T00:00:00Z',
          tags: ['open-vsx', 'vscode', 'theme'],
          iconUrl: null,
        },
      ],
      local,
    );

    const merged = mergeOpenVsxAppearanceItems(lilkaItems, openVsxItems);
    expect(merged.map((entry) => entry.title)).toEqual(['Dracula', 'Tokyo Night']);
    expect(merged[0]?.openVsxId).toBeUndefined();
    expect(merged[1]).toMatchObject({
      openVsxId: 'open-vsx.enkia.tokyo-night',
      sourceLabel: 'Open VSX',
      installed: true,
      active: true,
      removalTarget: { kind: 'theme', id: 'local-tokyo', marketplaceId: 'open-vsx.enkia.tokyo-night' },
    });

    expect(filterMarketItemsBySearch(merged, 'tokyo theme').map((entry) => entry.title)).toEqual(['Tokyo Night']);
    expect(filterMarketItemsBySearch(merged, 'enkia.tokyo-night').map((entry) => entry.title)).toEqual(['Tokyo Night']);
  });
});
