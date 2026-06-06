import { describe, expect, it } from 'bun:test';
import { buildMarketItems, filterMarketItemsByTab } from '@/client/lilka/features/console/views/MarketView/marketView.mappers';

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
