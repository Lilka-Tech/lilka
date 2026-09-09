import { expect, it } from 'bun:test';
import { dispatchMarketInstall } from '@/client/lilka/features/console/views/MarketView/marketInstall.handler';
import { downloadPublishedMarketplacePackage, toPublishedMarketplaceItems } from '@/client/lilka/features/console/views/MarketView/publishedMarketplace';

const local = { installedArtifacts: new Set<string>(), activeThemeMarketplaceId: null, activeIconMarketplaceId: null };
const entry = {
  ref: 'skill:owner/qa',
  marketplaceId: 'theme:owner/qa',
  name: 'QA',
  description: 'Description',
  version: '1.0.0',
  publisherId: 'owner',
  status: 'published',
  downloadCount: 0,
};

it('maps published resources with separate type identity and version-aware local state', () => {
  const [theme] = toPublishedMarketplaceItems('theme', [entry], local);
  expect(theme.apiCatalogRef).toBe(entry.marketplaceId);
  expect(theme.marketplaceCatalogVersion).toBe('1.0.0');
  expect(theme.installed).toBe(false);
  const installed = { ...local, installedArtifacts: new Set([`public:${theme.marketplaceCatalogId}@1.0.0#`]) };
  expect(toPublishedMarketplaceItems('theme', [entry], installed)[0].installed).toBe(true);
  const updated = toPublishedMarketplaceItems('theme', [{ ...entry, version: '1.1.0' }], installed)[0];
  expect(updated.id).toBe(theme.id);
  expect(updated.installed).toBe(false);
  expect(updated.versionChangeAvailable).toBe(true);
  expect(toPublishedMarketplaceItems('theme', [{ ...entry, version: null }], local)[0].installable).toBe(false);
  expect(toPublishedMarketplaceItems('theme', [{ ...entry, status: 'draft' }], local)).toEqual([]);
});

it('downloads full skill content through its own API and rejects a changed catalog version before installing', async () => {
  const [item] = toPublishedMarketplaceItems('skill', [entry], local);
  const files = [
    { path: 'SKILL.md', content: 'Instructions' },
    { path: 'scripts/check.sh', content: 'echo qa' },
  ];
  let installed: unknown;
  const api = {
    theme: async () => {
      throw new Error('wrong endpoint');
    },
    icon: async () => {
      throw new Error('wrong endpoint');
    },
    skill: async () => ({ name: 'QA', description: 'Description', version: '1.0.0', artifact: { files, scripts: [] } }),
  };
  await dispatchMarketInstall(item, {
    downloadPackage: () => downloadPublishedMarketplacePackage(item, api),
    saveRemoteSkill: async (input: unknown) => {
      installed = input;
    },
  } as never);
  expect(installed).toEqual({
    name: 'QA',
    description: 'Description',
    files,
    source: { catalogId: 'published:skill:skill:owner/qa', version: '1.0.0', digest: '' },
  });
  await expect(downloadPublishedMarketplacePackage(item, { ...api, skill: async () => ({ ...(await api.skill()), version: '2.0.0' }) })).rejects.toThrow(
    'version',
  );
});
