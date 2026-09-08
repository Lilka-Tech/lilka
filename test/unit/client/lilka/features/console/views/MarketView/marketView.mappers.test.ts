import { describe, expect, it } from 'bun:test';
import {
  buildMarketItems,
  filterMarketItemsBySearch,
  filterMarketItemsByTab,
  marketplaceArtifactKey,
  toGitMarketplaceItems,
} from '@/client/lilka/features/console/views/MarketView/marketView.mappers';

describe('marketView mappers', () => {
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
