import { t as uiText } from '@/client/lilka/i18n';
import type {
  MarketCategory,
  MarketFilterId,
  MarketItem,
  MarketOrigin,
  MarketQuickFilter,
  MarketScopeKind,
  MarketSortId,
  OfficialHookPreview,
  OfficialToolPreview,
} from './types';

type AgencyCatalogEntry = {
  id: string;
  ref: string;
  name: string;
  description: string;
  type: string;
  downloadCount: number;
  tags: string[];
  publisherId: string;
  price: number;
  currency: string;
  status: string;
};

type SkillCatalogEntry = {
  ref: string;
  name: string;
  description: string;
  source: string;
  publisherId: string | null;
  downloadCount: number;
  status: string;
};

type AppearanceCatalogEntry = {
  marketplaceId: string;
  name: string;
  description: string;
  source: string;
  publisherId: string | null;
  downloadCount: number;
  status: string;
  publishedAt: string | Date | null;
};

type LocalInstallState = {
  installedSkillRefs: Set<string>;
  themePreviewTokens?: Map<string, Record<string, string>>;
  installedThemeMarketplaceIds: Set<string>;
  installedIconMarketplaceIds: Set<string>;
  activeThemeMarketplaceId: string | null;
  activeIconMarketplaceId: string | null;
  installedToolArtifacts?: Set<string>;
  installedOfficialPackSlugs?: Set<string>;
  officialPackRemovalTargets?: Map<string, MarketItem['removalTarget']>;
  installedPluginCatalogRefs?: Set<string>;
  removalTargets?: Map<string, MarketItem['removalTarget']>;
  installedArtifacts?: Set<string>;
  activeScope?: MarketScopeKind;
  installedArtifactsByScope?: Record<MarketScopeKind, Set<string>>;
  installedToolArtifactsByScope?: Record<MarketScopeKind, Set<string>>;
  installedOfficialPackSlugsByScope?: Record<MarketScopeKind, Set<string>>;
  installedPluginCatalogRefsByScope?: Record<MarketScopeKind, Set<string>>;
  removalTargetsByScope?: Record<MarketScopeKind, Map<string, MarketItem['removalTarget']>>;
};

export type GitMarketplaceCatalogEntry = {
  id: string;
  name: string;
  description: string;
  type: 'agent' | 'line' | 'skill' | 'plugin' | 'theme' | 'iconTheme' | 'tool' | 'toolPack' | 'hook';
  version: string;
  downloads: number;
  tags: string[];
  publishedAt: string;
  digest?: string;
  publisher?: string;
  isDefault?: boolean;
  toolCount?: number;
  tools?: OfficialToolPreview[];
  source?:
    | { kind: 'github'; owner: string; repo: string; ref: string; path: string }
    | { kind: 'official'; packSlug: string }
    | { kind: string; owner?: string; repo?: string; ref?: string; path?: string; packSlug?: string };
};

export function marketplaceArtifactKey(catalog: 'public' | 'paid', listingId: string, version: string, digest?: string): string {
  return `${catalog}:${listingId}@${version}#${digest?.replace(/^sha256:/, '') ?? ''}`;
}

export function isOfficialMarketItem(
  item: Pick<MarketItem, 'origin' | 'officialPackSlug' | 'officialHookPackSlug' | 'isDefaultPack' | 'sellerId' | 'sellerName'>,
): boolean {
  if (item.origin === 'official') return true;
  if (item.origin === 'community') return false;
  if (item.officialPackSlug || item.officialHookPackSlug || item.isDefaultPack) return true;
  const sellerId = item.sellerId?.toLowerCase() ?? '';
  const sellerName = item.sellerName?.toLowerCase() ?? '';
  return sellerId === 'lilka' || sellerId === 'lilka-tech' || sellerName === 'lilka official' || sellerName === 'lilka' || sellerName === 'lilka-tech';
}

export function marketItemOrigin(
  item: Pick<MarketItem, 'origin' | 'officialPackSlug' | 'officialHookPackSlug' | 'isDefaultPack' | 'sellerId' | 'sellerName'>,
): MarketOrigin {
  return isOfficialMarketItem(item) ? 'official' : 'community';
}

function resolveScopeInstalled(
  entry: GitMarketplaceCatalogEntry,
  officialPackSlug: string | undefined,
  key: string,
  local: LocalInstallState,
  scope: MarketScopeKind,
): { installed: boolean; hasRecord: boolean; exact: boolean; removalTarget?: MarketItem['removalTarget'] } {
  const artifacts = local.installedArtifactsByScope?.[scope] ?? local.installedArtifacts;
  const toolArtifacts = local.installedToolArtifactsByScope?.[scope] ?? local.installedToolArtifacts;
  const officialPacks = local.installedOfficialPackSlugsByScope?.[scope] ?? local.installedOfficialPackSlugs;
  const pluginRefs = local.installedPluginCatalogRefsByScope?.[scope] ?? local.installedPluginCatalogRefs;
  const removalTargets = local.removalTargetsByScope?.[scope] ?? local.removalTargets;

  const records = [...(artifacts ?? [])].filter((value) => value.startsWith(`public:${entry.id}@`));
  const exact = records.includes(key);
  const hasRecord = records.length > 0;

  if (officialPackSlug) {
    const installed = officialPacks?.has(officialPackSlug) === true;
    const removalTarget =
      local.removalTargetsByScope?.[scope]?.get(`officialToolPack:${officialPackSlug}`) ?? local.officialPackRemovalTargets?.get(officialPackSlug);
    return { installed, hasRecord: false, exact: false, removalTarget };
  }
  if (entry.type === 'plugin') {
    const installed = pluginRefs?.has(`${entry.id}@${entry.version}`) === true;
    return { installed, hasRecord, exact, removalTarget: removalTargets?.get(`plugin:${entry.id}@${entry.version}`) };
  }
  if (entry.type === 'tool' || entry.type === 'toolPack') {
    const installed = hasRecord ? exact : toolArtifacts?.has(key) === true;
    return { installed, hasRecord, exact, removalTarget: removalTargets?.get(key) };
  }
  if (entry.type === 'skill') {
    const installed = hasRecord ? exact : local.installedSkillRefs.has(`marketplace:${entry.id}@${entry.version}`);
    return { installed, hasRecord, exact, removalTarget: removalTargets?.get(key) };
  }
  return { installed: hasRecord ? exact : false, hasRecord, exact, removalTarget: removalTargets?.get(key) };
}

export function toGitMarketplaceItems(entries: GitMarketplaceCatalogEntry[], local: LocalInstallState): MarketItem[] {
  return entries.map((entry) => {
    const isOfficial = entry.source?.kind === 'official' && typeof entry.source.packSlug === 'string';
    const officialPackSlug = isOfficial && entry.source && 'packSlug' in entry.source ? entry.source.packSlug : undefined;
    const githubOwner = entry.source && 'owner' in entry.source && typeof entry.source.owner === 'string' ? entry.source.owner : undefined;
    const key = marketplaceArtifactKey('public', entry.id, entry.version, entry.digest);
    const isAppearance = entry.type === 'theme' || entry.type === 'iconTheme';
    const origin: MarketOrigin =
      isOfficial || !githubOwner || githubOwner.toLowerCase() === 'lilka-tech' || githubOwner.toLowerCase() === 'lilka' ? 'official' : 'community';

    if (isAppearance) {
      const records = [...(local.installedArtifacts ?? [])].filter((value) => value.startsWith(`public:${entry.id}@`));
      const exact = records.includes(key);
      const hasRecord = records.length > 0;
      const appearanceInstalled = entry.type === 'theme' ? local.installedThemeMarketplaceIds.has(entry.id) : local.installedIconMarketplaceIds.has(entry.id);
      const appearanceActive = entry.type === 'theme' ? local.activeThemeMarketplaceId === entry.id : local.activeIconMarketplaceId === entry.id;
      const installed = hasRecord ? exact : appearanceInstalled;
      return {
        id: `git-marketplace:${entry.id}@${entry.version}`,
        sellerId: isOfficial ? 'lilka' : (githubOwner ?? 'lilka'),
        sellerName: isOfficial ? (entry.publisher ?? 'Lilka Official') : (githubOwner ?? 'Lilka'),
        sellerAvatarUrl: null,
        type: entry.type,
        title: entry.name,
        description: entry.description,
        tags: entry.tags.slice(0, 10),
        price: 0,
        currency: 'usd',
        status: 'published',
        downloadCount: entry.downloads,
        createdAt: entry.publishedAt,
        publishedAt: entry.publishedAt,
        marketplaceCatalogId: entry.id,
        marketplaceCatalogVersion: entry.version,
        paidDigest: entry.digest?.replace(/^sha256:/, ''),
        appearanceMarketplaceId: entry.id,
        origin,
        sourceLabel: origin === 'official' ? 'Lilka Official' : (githubOwner ?? 'Community'),
        themePreviewTokens: entry.type === 'theme' ? local.themePreviewTokens?.get(entry.id) : undefined,
        installed,
        removalTarget: local.removalTargets?.get(`${entry.type}:${entry.id}`),
        active: appearanceActive && (!hasRecord || exact),
        installable: true,
        versionChangeAvailable: hasRecord && !exact,
      };
    }

    const activeScope = local.activeScope ?? 'user';
    const hasScopedMaps = Boolean(
      local.installedArtifactsByScope ||
        local.installedToolArtifactsByScope ||
        local.installedOfficialPackSlugsByScope ||
        local.installedPluginCatalogRefsByScope,
    );

    const userState = resolveScopeInstalled(entry, officialPackSlug, key, local, 'user');
    const projectState = hasScopedMaps ? resolveScopeInstalled(entry, officialPackSlug, key, local, 'project') : null;
    const activeState = hasScopedMaps ? (activeScope === 'project' ? (projectState ?? userState) : userState) : userState;

    const installedScopes: MarketScopeKind[] = [];
    if (userState.installed) installedScopes.push('user');
    if (projectState?.installed) installedScopes.push('project');

    return {
      id: `git-marketplace:${entry.id}@${entry.version}`,
      sellerId: isOfficial ? 'lilka' : (githubOwner ?? 'lilka'),
      sellerName: isOfficial ? (entry.publisher ?? 'Lilka Official') : (githubOwner ?? 'Lilka'),
      sellerAvatarUrl: null,
      type: entry.type,
      title: entry.name,
      description: entry.description,
      tags: entry.tags.slice(0, 10),
      price: 0,
      currency: 'usd',
      status: 'published',
      downloadCount: entry.downloads,
      createdAt: entry.publishedAt,
      publishedAt: entry.publishedAt,
      marketplaceCatalogId: entry.id,
      marketplaceCatalogVersion: entry.version,
      paidDigest: entry.digest?.replace(/^sha256:/, ''),
      skillCatalogRef: entry.type === 'skill' ? `marketplace:${entry.id}@${entry.version}` : undefined,
      officialPackSlug,
      isDefaultPack: isOfficial ? entry.isDefault === true : undefined,
      officialTools: isOfficial ? entry.tools : undefined,
      origin,
      sourceLabel: isOfficial
        ? entry.isDefault
          ? 'Lilka Official · Padrão'
          : 'Lilka Official'
        : origin === 'official'
          ? 'Lilka Official'
          : (githubOwner ?? 'Community'),
      installed: activeState.installed,
      installedScopes: hasScopedMaps ? installedScopes : activeState.installed ? ['user'] : [],
      removalTarget: activeState.removalTarget,
      active: false,
      installable: true,
      versionChangeAvailable: !officialPackSlug && activeState.hasRecord && !activeState.exact,
    };
  });
}

export type OpenVsxAppearanceCatalogEntry = {
  id: string;
  extensionId: string;
  type: 'theme' | 'iconTheme';
  name: string;
  description: string;
  version: string;
  publisher: string;
  downloads: number;
  publishedAt: string;
  tags: string[];
  iconUrl: string | null;
};

export function toOpenVsxAppearanceMarketItems(entries: readonly OpenVsxAppearanceCatalogEntry[], local: LocalInstallState): MarketItem[] {
  return entries.map((entry) => {
    const records = [...(local.installedArtifacts ?? [])].filter((value) => value.startsWith(`public:${entry.id}@`));
    const hasRecord = records.length > 0;
    const sameVersion = records.some((value) => value.startsWith(`public:${entry.id}@${entry.version}#`));
    const appearanceInstalled = entry.type === 'theme' ? local.installedThemeMarketplaceIds.has(entry.id) : local.installedIconMarketplaceIds.has(entry.id);
    const appearanceActive = entry.type === 'theme' ? local.activeThemeMarketplaceId === entry.id : local.activeIconMarketplaceId === entry.id;
    const installed = hasRecord ? sameVersion : appearanceInstalled;

    return {
      id: `open-vsx:${entry.type}:${entry.id}@${entry.version}`,
      sellerId: entry.publisher,
      sellerName: entry.publisher,
      sellerAvatarUrl: entry.iconUrl,
      type: entry.type,
      title: entry.name,
      description: entry.description,
      tags: entry.tags.slice(0, 10),
      price: 0,
      currency: 'usd',
      status: 'published',
      downloadCount: entry.downloads,
      createdAt: entry.publishedAt,
      publishedAt: entry.publishedAt,
      marketplaceCatalogId: entry.id,
      marketplaceCatalogVersion: entry.version,
      appearanceMarketplaceId: entry.id,
      openVsxId: entry.id,
      openVsxExtensionId: entry.extensionId,
      origin: 'community',
      sourceLabel: 'Open VSX',
      themePreviewTokens: entry.type === 'theme' ? local.themePreviewTokens?.get(entry.id) : undefined,
      installed,
      removalTarget: local.removalTargets?.get(`${entry.type}:${entry.id}`),
      active: appearanceActive && (!hasRecord || sameVersion),
      installable: true,
      versionChangeAvailable: hasRecord && !sameVersion,
    };
  });
}

function normalizeAppearanceTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function mergeOpenVsxAppearanceItems(primaryItems: readonly MarketItem[], openVsxItems: readonly MarketItem[]): MarketItem[] {
  if (openVsxItems.length === 0) return [...primaryItems];
  const seenMarketplaceIds = new Set<string>();
  const seenTitles = new Set<string>();

  for (const item of primaryItems) {
    if (item.type !== 'theme' && item.type !== 'iconTheme') continue;
    if (item.appearanceMarketplaceId) {
      seenMarketplaceIds.add(`${item.type}:${item.appearanceMarketplaceId.toLowerCase()}`);
    }
    const normalizedTitle = normalizeAppearanceTitle(item.title);
    if (normalizedTitle) {
      seenTitles.add(`${item.type}:${normalizedTitle}`);
    }
  }

  const merged = [...primaryItems];
  for (const item of openVsxItems) {
    const idKey = item.appearanceMarketplaceId ? `${item.type}:${item.appearanceMarketplaceId.toLowerCase()}` : null;
    const titleKey = `${item.type}:${normalizeAppearanceTitle(item.title)}`;
    if ((idKey && seenMarketplaceIds.has(idKey)) || seenTitles.has(titleKey)) continue;
    if (idKey) seenMarketplaceIds.add(idKey);
    seenTitles.add(titleKey);
    merged.push(item);
  }
  return merged;
}

export type OfficialHookPackCatalogEntry = {
  slug: string;
  name: string;
  description: string;
  version: string;
  publisher: string;
  tags: string[];
  publishedAt: string;
  hooks: OfficialHookPreview[];
  installedInUser: boolean;
  installedInProject: boolean;
};

export function toOfficialHookPackItems(
  entries: readonly OfficialHookPackCatalogEntry[],
  activeScope?: { kind: 'user' } | { kind: 'project'; projectId: string },
): MarketItem[] {
  return entries.map((entry) => {
    const installedScopes: MarketScopeKind[] = [];
    if (entry.installedInUser) installedScopes.push('user');
    if (entry.installedInProject) installedScopes.push('project');

    const installed = activeScope
      ? activeScope.kind === 'project'
        ? entry.installedInProject
        : entry.installedInUser
      : entry.installedInUser || entry.installedInProject;

    const removalTarget: MarketItem['removalTarget'] = activeScope
      ? activeScope.kind === 'project'
        ? entry.installedInProject
          ? { kind: 'officialHookPack', packSlug: entry.slug, scope: 'project', projectId: activeScope.projectId }
          : undefined
        : entry.installedInUser
          ? { kind: 'officialHookPack', packSlug: entry.slug, scope: 'user', projectId: null }
          : undefined
      : entry.installedInUser
        ? { kind: 'officialHookPack', packSlug: entry.slug, scope: 'user', projectId: null }
        : undefined;

    return {
      id: `official-hook-pack:${entry.slug}@${entry.version}`,
      sellerId: 'lilka',
      sellerName: entry.publisher || 'Lilka Official',
      sellerAvatarUrl: null,
      type: 'hook',
      title: entry.name,
      description: entry.description,
      tags: entry.tags.slice(0, 10),
      price: 0,
      currency: 'usd',
      status: 'published',
      downloadCount: 0,
      createdAt: entry.publishedAt,
      publishedAt: entry.publishedAt,
      marketplaceCatalogId: entry.slug,
      marketplaceCatalogVersion: entry.version,
      officialHookPackSlug: entry.slug,
      officialHooks: entry.hooks,
      origin: 'official',
      sourceLabel: 'Lilka Official',
      installed,
      installedScopes,
      installable: true,
      removalTarget,
    };
  });
}

export interface OfficialTriggerPackCatalogEntry {
  slug: string;
  name: string;
  description: string;
  version: string;
  publisher: string;
  tags: string[];
  publishedAt: string;
  triggers: Array<{ slug: string; name: string; description: string; type: string; targetKind: string; evalAction?: string; active: boolean }>;
  installedInUser: boolean;
  installedInProject: boolean;
}

export function toOfficialTriggerPackItems(
  entries: readonly OfficialTriggerPackCatalogEntry[],
  activeScope?: { kind: 'user' } | { kind: 'project'; projectId: string },
): MarketItem[] {
  return entries.map((entry) => {
    const installedScopes: MarketScopeKind[] = [];
    if (entry.installedInUser) installedScopes.push('user');
    if (entry.installedInProject) installedScopes.push('project');

    const installed = activeScope
      ? activeScope.kind === 'project'
        ? entry.installedInProject
        : entry.installedInUser
      : entry.installedInUser || entry.installedInProject;

    const removalTarget: MarketItem['removalTarget'] = activeScope
      ? activeScope.kind === 'project'
        ? entry.installedInProject
          ? { kind: 'officialTriggerPack', packSlug: entry.slug, scope: 'project', projectId: activeScope.projectId }
          : undefined
        : entry.installedInUser
          ? { kind: 'officialTriggerPack', packSlug: entry.slug, scope: 'user', projectId: null }
          : undefined
      : entry.installedInUser
        ? { kind: 'officialTriggerPack', packSlug: entry.slug, scope: 'user', projectId: null }
        : undefined;

    return {
      id: `official-trigger-pack:${entry.slug}@${entry.version}`,
      sellerId: 'lilka',
      sellerName: entry.publisher || 'Lilka Official',
      sellerAvatarUrl: null,
      type: 'triggerPack',
      title: entry.name,
      description: entry.description,
      tags: entry.tags.slice(0, 10),
      price: 0,
      currency: 'usd',
      status: 'published',
      downloadCount: 0,
      createdAt: entry.publishedAt,
      publishedAt: entry.publishedAt,
      marketplaceCatalogId: entry.slug,
      marketplaceCatalogVersion: entry.version,
      officialTriggerPackSlug: entry.slug,
      officialTriggers: entry.triggers,
      origin: 'official',
      sourceLabel: 'Lilka Official',
      installed,
      installedScopes,
      installable: true,
      removalTarget,
    };
  });
}

export type BuildMarketItemsInput = {
  agencyEntries: AgencyCatalogEntry[];
  skills: SkillCatalogEntry[];
  themeEntries: AppearanceCatalogEntry[];
  iconEntries: AppearanceCatalogEntry[];
  localInstallState: LocalInstallState;
  agencyEnabled: boolean;
  skillsEnabled: boolean;
  themesEnabled: boolean;
  iconsEnabled: boolean;
  skillsError: boolean;
  themesError: boolean;
  iconsError: boolean;
  filter: MarketFilterId;
  search: string;
  sort: MarketSortId;
  now?: number;
};

export function buildMarketItems(input: BuildMarketItemsInput): MarketItem[] {
  const data = dedupeAppearanceCatalogItems(
    dedupeMarketItems([
      ...toAgencyCatalogMarketItems(input.agencyEnabled ? input.agencyEntries : [], input.localInstallState),
      ...toSkillCatalogMarketItems(input.skillsEnabled && !input.skillsError ? input.skills : [], input.localInstallState),
      ...toAppearanceThemeCatalogMarketItems(input.themesEnabled && !input.themesError ? input.themeEntries : [], input.localInstallState),
      ...toAppearanceIconCatalogMarketItems(input.iconsEnabled && !input.iconsError ? input.iconEntries : [], input.localInstallState),
    ]),
  );
  const byTab = filterMarketItemsByTab(data, input.filter);
  const filtered = filterMarketItemsBySearch(byTab, input.search);

  return sortMarketItems(filtered, input.sort, input.now ?? Date.now());
}

export function filterMarketItemsBySearch(items: MarketItem[], search: string): MarketItem[] {
  const query = search.trim().toLowerCase();
  if (!query) return items;
  const tokens = query.split(/\s+/).filter(Boolean);

  return items.filter((item) => {
    const directMatch =
      item.title.toLowerCase().includes(query) ||
      item.description.toLowerCase().includes(query) ||
      item.tags.some((tag) => tag.toLowerCase().includes(query)) ||
      item.sellerName?.toLowerCase().includes(query) ||
      item.openVsxExtensionId?.toLowerCase().includes(query) ||
      item.marketplaceCatalogId?.toLowerCase().includes(query) ||
      item.officialPackSlug?.toLowerCase().includes(query) ||
      item.officialHookPackSlug?.toLowerCase().includes(query) ||
      item.officialTools?.some(
        (tool) => tool.name.toLowerCase().includes(query) || tool.slug.toLowerCase().includes(query) || tool.description.toLowerCase().includes(query),
      ) ||
      item.officialHooks?.some(
        (hook) =>
          hook.name.toLowerCase().includes(query) ||
          hook.slug.toLowerCase().includes(query) ||
          hook.event.toLowerCase().includes(query) ||
          hook.description.toLowerCase().includes(query),
      );
    if (directMatch) return true;
    if (tokens.length <= 1) return false;

    const haystack = [item.title, item.description, item.sellerName ?? '', item.openVsxExtensionId ?? '', item.marketplaceCatalogId ?? '', ...item.tags]
      .join(' ')
      .toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}

export function filterMarketItemsByTab(items: MarketItem[], filter: MarketFilterId): MarketItem[] {
  if (filter === 'all') return items;
  if (filter === 'mcp') return items.filter((item) => item.tags.some((tag) => tag.toLowerCase() === 'mcp'));
  if (filter === 'iconTheme') return items.filter((item) => item.type === 'iconTheme');
  if (filter === 'theme') return items.filter((item) => item.type === 'theme');
  return items.filter((item) => item.type === filter);
}

export function filterMarketItemsByCategory(items: MarketItem[], category: MarketCategory, activeScope: MarketScopeKind = 'user'): MarketItem[] {
  if (category === 'discover') return items;
  if (category === 'installed') {
    return items.filter((item) => {
      const appearance = item.type === 'theme' || item.type === 'iconTheme';
      if (activeScope === 'project' && appearance) return false;
      return Boolean(item.installed || item.active);
    });
  }
  return filterMarketItemsByTab(items, category);
}

export function filterMarketItemsByQuickFilter(items: MarketItem[], quickFilter: MarketQuickFilter, activeScope: MarketScopeKind = 'user'): MarketItem[] {
  if (quickFilter === 'official') return items.filter((item) => isOfficialMarketItem(item));
  if (quickFilter === 'installed') {
    return items.filter((item) => {
      const appearance = item.type === 'theme' || item.type === 'iconTheme';
      if (activeScope === 'project' && appearance) return false;
      return Boolean(item.installed || item.active);
    });
  }
  return items;
}

export function sortMarketItems(items: MarketItem[], sort: MarketSortId, now = Date.now()): MarketItem[] {
  const sorted = [...items];
  if (sort === 'name') {
    return sorted.sort((left, right) => left.title.localeCompare(right.title));
  }
  if (sort === 'famous') {
    return sorted.sort((left, right) => right.downloadCount - left.downloadCount || left.title.localeCompare(right.title));
  }
  if (sort === 'trending') {
    return sorted.sort(
      (left, right) =>
        getListingTime(right, now) - getListingTime(left, now) ||
        getTrendingScore(right, now) - getTrendingScore(left, now) ||
        left.title.localeCompare(right.title),
    );
  }
  return sorted.sort((left, right) => getListingTime(right, now) - getListingTime(left, now) || left.title.localeCompare(right.title));
}

export function toAgencyCatalogMarketItems(entries: AgencyCatalogEntry[], _local: LocalInstallState): MarketItem[] {
  return entries.map((entry) => ({
    id: `catalog:${entry.id}`,
    sellerId: entry.publisherId,
    sellerName: sourceLabel(entry.publisherId),
    sellerAvatarUrl: null,
    type: entry.type === 'agent' ? 'agent' : 'line',
    title: entry.name,
    description: entry.description,
    tags: entry.tags.slice(0, 10),
    price: entry.price,
    currency: entry.currency,
    status: entry.status,
    downloadCount: entry.downloadCount,
    createdAt: new Date(0).toISOString(),
    publishedAt: null,
    agencyCatalogId: entry.id,
    sourceLabel: sourceLabel(entry.publisherId),
    installable: true,
  }));
}

export function toSkillCatalogMarketItems(skills: SkillCatalogEntry[], local: LocalInstallState): MarketItem[] {
  return skills.map((skill) => ({
    id: `skill-catalog:${skill.ref}`,
    sellerId: skill.publisherId,
    sellerName: sourceLabel(skill.source),
    sellerAvatarUrl: null,
    type: 'skill',
    title: skill.name,
    description: skill.description,
    tags: [sourceLabel(skill.source), 'Catalog'].slice(0, 10),
    price: 0,
    currency: 'usd',
    status: skill.status,
    downloadCount: skill.downloadCount,
    createdAt: new Date(0).toISOString(),
    publishedAt: null,
    skillCatalogRef: skill.ref,
    sourceLabel: sourceLabel(skill.source),
    installed: local.installedSkillRefs.has(skill.ref),
    installable: true,
  }));
}

export function toAppearanceThemeCatalogMarketItems(themes: AppearanceCatalogEntry[], local: LocalInstallState): MarketItem[] {
  return themes.map((theme) => ({
    id: `appearance-theme:${theme.marketplaceId}`,
    sellerId: theme.publisherId,
    sellerName: sourceLabel(theme.source),
    sellerAvatarUrl: null,
    type: 'theme',
    title: theme.name,
    description: theme.description || uiText('console.color.theme.published.by.7ea967', { value0: sourceLabel(theme.source) }),
    tags: [uiText('console.catalog.d92b81'), sourceLabel(theme.source), uiText('console.applicable.bf1944')].slice(0, 10),
    price: 0,
    currency: 'usd',
    status: theme.status,
    downloadCount: theme.downloadCount,
    createdAt: listingIso(theme.publishedAt),
    publishedAt: listingIso(theme.publishedAt),
    appearanceMarketplaceId: theme.marketplaceId,
    removalTarget: local.removalTargets?.get(`theme:${theme.marketplaceId}`),
    sourceLabel: sourceLabel(theme.source),
    installed: local.installedThemeMarketplaceIds.has(theme.marketplaceId),
    installable: true,
    active: local.activeThemeMarketplaceId === theme.marketplaceId,
  }));
}

export function toAppearanceIconCatalogMarketItems(icons: AppearanceCatalogEntry[], local: LocalInstallState): MarketItem[] {
  return icons.map((icon) => ({
    id: `appearance-icon-theme:${icon.marketplaceId}`,
    sellerId: icon.publisherId,
    sellerName: sourceLabel(icon.source),
    sellerAvatarUrl: null,
    type: 'iconTheme',
    title: icon.name,
    description: icon.description || uiText('console.icon.theme.published.by.c457e2', { value0: sourceLabel(icon.source) }),
    tags: [uiText('console.catalog.d92b81'), sourceLabel(icon.source), 'Code', 'Cowork'].slice(0, 10),
    price: 0,
    currency: 'usd',
    status: icon.status,
    downloadCount: icon.downloadCount,
    createdAt: listingIso(icon.publishedAt),
    publishedAt: listingIso(icon.publishedAt),
    appearanceMarketplaceId: icon.marketplaceId,
    removalTarget: local.removalTargets?.get(`iconTheme:${icon.marketplaceId}`),
    sourceLabel: sourceLabel(icon.source),
    installed: local.installedIconMarketplaceIds.has(icon.marketplaceId),
    installable: true,
    active: local.activeIconMarketplaceId === icon.marketplaceId,
  }));
}

export function dedupeMarketItems(items: MarketItem[]): MarketItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

export function dedupeAppearanceCatalogItems(items: MarketItem[]): MarketItem[] {
  const byMarketplaceId = new Map<string, MarketItem>();
  const duplicateThemeIds = new Set<string>();

  for (const item of items) {
    if ((item.type !== 'theme' && item.type !== 'iconTheme') || !item.appearanceMarketplaceId) continue;
    const existing = byMarketplaceId.get(item.appearanceMarketplaceId);
    if (!existing) {
      byMarketplaceId.set(item.appearanceMarketplaceId, item);
      continue;
    }
    const preferred = existing.type === 'iconTheme' ? existing : item.type === 'iconTheme' ? item : existing;
    const discarded = preferred === existing ? item : existing;
    byMarketplaceId.set(item.appearanceMarketplaceId, preferred);
    if (discarded.type === 'theme') duplicateThemeIds.add(discarded.id);
  }

  return items.filter((item) => !duplicateThemeIds.has(item.id));
}

export function getListingTime(item: MarketItem, _now?: number): number {
  const parsed = Date.parse(item.publishedAt ?? item.createdAt);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function getTrendingScore(item: MarketItem, now: number): number {
  const ageDays = Math.max(1, (now - getListingTime(item)) / 86_400_000);
  return (item.downloadCount + 1) / Math.sqrt(ageDays);
}

function sourceLabel(source: string | null | undefined): string {
  if (!source) return 'Marketplace';
  if (source === 'lilka') return 'Lilka';
  if (source === 'skills-sh') return 'skills.sh';
  if (source === 'openvsx') return 'Open VSX';
  if (source === 'huggingface') return 'Hugging Face';
  if (source === 'skillregistry') return 'SkillRegistry';
  return source;
}

function listingIso(value: string | Date | null | undefined): string {
  if (!value) return new Date(0).toISOString();
  if (value instanceof Date) return value.toISOString();
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? new Date(0).toISOString() : new Date(parsed).toISOString();
}
