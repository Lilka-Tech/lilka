import { t as uiText } from '@/client/lilka/i18n';
import type { SaveRemoteSkillInput } from '@/server/lilka/skills/domain/types/skill-catalog.types';
import { isAppearanceCatalogPlaceholder } from '@/server/shared/marketplace/appearance-catalog.constants';
import type { MarketItem } from './types';

type DownloadedPackage = {
  packageJson: Record<string, unknown>;
  entry?: { digest?: string };
};

export type MarketInstallDispatch = {
  saveAppearanceTheme: (input: {
    marketplaceId: string;
    name: string;
    description?: string | null;
    tokens: Record<string, string>;
    background?: Record<string, unknown> | null;
    ui?: Record<string, unknown> | null;
    editor?: Record<string, unknown> | null;
    preview?: Record<string, unknown> | null;
    activate?: boolean;
  }) => Promise<{ id: string }>;
  saveAppearanceIcon: (input: {
    marketplaceId: string;
    name: string;
    description?: string | null;
    definition: Record<string, unknown>;
    assets: Record<string, string>;
    fallback?: Record<string, unknown> | null;
    activate?: boolean;
  }) => Promise<{ id: string }>;
  saveRemoteSkill: (input: SaveRemoteSkillInput) => Promise<unknown>;
  importPackage: (input: Record<string, unknown>) => Promise<unknown>;
  installCatalogSkill: (input: { ref: string }) => Promise<{ success: boolean; skillId: string | null }>;
  downloadPackage: (input: { id: string; version: string }) => Promise<DownloadedPackage>;
  installOpenVsxAppearance?: (input: { id: string; type: 'theme' | 'iconTheme'; version?: string; activate?: boolean }) => Promise<{ id: string }>;
  installGitPlugin?: (input: { id: string; version: string; scope: 'personal' | 'project'; projectId?: string | null }) => Promise<unknown>;
  installOfficialPack?: (input: { packSlug: string; scope: 'user' | 'project'; projectId?: string | null }) => Promise<unknown>;
  installOfficialHookPack?: (input: { packSlug: string; scope: 'user' | 'project'; projectId?: string | null; agentName?: string }) => Promise<unknown>;
  installOfficialTriggerPack?: (input: { packSlug: string; scope: 'user' | 'project'; projectId?: string | null }) => Promise<unknown>;
  saveTool: (input: { projectId?: string | null; artifact: Record<string, unknown>; approve: boolean }) => Promise<unknown>;
  savePack: (input: { projectId?: string | null; artifact: Record<string, unknown> }) => Promise<unknown>;
  installDotAgentsHook?: (input: { projectId: string; name: string; yaml: string }) => Promise<unknown>;
  installHookBundle?: (input: {
    projectId: string;
    manifest: Record<string, unknown>;
    files: Record<string, string>;
    agentName?: string;
    resolution?: 'compose' | 'override';
    source?: string;
  }) => Promise<unknown>;
  /** Selected agent for a hook bundle binding (per-agent, inheriting the project scope). */
  agentName?: string;
  projectId?: string | null;
};

export async function dispatchMarketInstall(item: MarketItem, dispatch: MarketInstallDispatch): Promise<unknown> {
  if (item.skillCatalogRef && item.installed) return;

  if (item.officialPackSlug) {
    if (!dispatch.installOfficialPack) throw new Error('Official tool pack installation is unavailable.');
    return dispatch.installOfficialPack({
      packSlug: item.officialPackSlug,
      scope: dispatch.projectId ? 'project' : 'user',
      projectId: dispatch.projectId ?? null,
    });
  }

  if (item.officialHookPackSlug) {
    if (!dispatch.installOfficialHookPack) throw new Error('Official hook pack installation is unavailable.');
    return dispatch.installOfficialHookPack({
      packSlug: item.officialHookPackSlug,
      scope: dispatch.projectId ? 'project' : 'user',
      projectId: dispatch.projectId ?? null,
      ...(dispatch.agentName ? { agentName: dispatch.agentName } : {}),
    });
  }

  if (item.officialTriggerPackSlug) {
    if (!dispatch.installOfficialTriggerPack) throw new Error('Official trigger pack installation is unavailable.');
    return dispatch.installOfficialTriggerPack({
      packSlug: item.officialTriggerPackSlug,
      scope: dispatch.projectId ? 'project' : 'user',
      projectId: dispatch.projectId ?? null,
    });
  }

  if (item.openVsxId && (item.type === 'theme' || item.type === 'iconTheme')) {
    if (item.active && !item.versionChangeAvailable) return;
    if (!dispatch.installOpenVsxAppearance) {
      throw new Error(
        item.type === 'theme'
          ? uiText('console.could.not.download.the.theme.try.another.item.or.6e7d61')
          : uiText('console.could.not.download.the.icon.package.try.another.item.abd0ad'),
      );
    }
    return dispatch.installOpenVsxAppearance({
      id: item.openVsxId,
      type: item.type,
      ...(item.marketplaceCatalogVersion ? { version: item.marketplaceCatalogVersion } : {}),
      activate: true,
    });
  }

  if (item.marketplaceCatalogId && item.marketplaceCatalogVersion && item.type === 'theme') {
    if (item.active && !item.versionChangeAvailable) return;
    const { packageJson: theme } = await dispatch.downloadPackage({
      id: item.marketplaceCatalogId,
      version: item.marketplaceCatalogVersion,
    });
    if (isAppearanceCatalogPlaceholder(theme.tokens as Record<string, string>)) {
      throw new Error(uiText('console.could.not.download.the.theme.try.another.item.or.6e7d61'));
    }
    return dispatch.saveAppearanceTheme({
      marketplaceId: item.marketplaceCatalogId,
      name: String(theme.name),
      description: typeof theme.description === 'string' ? theme.description : null,
      tokens: theme.tokens as Record<string, string>,
      background: (theme.background as Record<string, unknown> | null) ?? null,
      ui: (theme.ui as Record<string, unknown> | null) ?? null,
      editor: (theme.editor as Record<string, unknown> | null) ?? null,
      preview: (theme.preview as Record<string, unknown> | null) ?? null,
      activate: true,
    });
  }

  if (item.marketplaceCatalogId && item.marketplaceCatalogVersion && item.type === 'iconTheme') {
    if (item.active && !item.versionChangeAvailable) return;
    const { packageJson: icon } = await dispatch.downloadPackage({
      id: item.marketplaceCatalogId,
      version: item.marketplaceCatalogVersion,
    });
    if (isAppearanceCatalogPlaceholder(icon.definition as Record<string, string>)) {
      throw new Error(uiText('console.could.not.download.the.icon.package.try.another.item.abd0ad'));
    }
    return dispatch.saveAppearanceIcon({
      marketplaceId: item.marketplaceCatalogId,
      name: String(icon.name),
      description: typeof icon.description === 'string' ? icon.description : null,
      definition: icon.definition as Record<string, unknown>,
      assets: icon.assets as Record<string, string>,
      fallback: (icon.fallback as Record<string, unknown> | null) ?? null,
      activate: true,
    });
  }

  if (item.marketplaceCatalogId && item.marketplaceCatalogVersion && item.type === 'skill' && !item.installed) {
    const { packageJson } = await dispatch.downloadPackage({
      id: item.marketplaceCatalogId,
      version: item.marketplaceCatalogVersion,
    });
    const files = packageJson.files;
    if (!Array.isArray(files) || files.length === 0) throw new Error('Skill package contains no installable files.');
    return dispatch.saveRemoteSkill({
      source: { catalogId: item.marketplaceCatalogId, version: item.marketplaceCatalogVersion, digest: item.paidDigest ?? '' },
      name: String(packageJson.name),
      description: typeof packageJson.description === 'string' ? packageJson.description : '',
      files: files as SaveRemoteSkillInput['files'],
    });
  }

  if (item.skillCatalogRef && !item.installed) {
    const installed = await dispatch.installCatalogSkill({
      ref: item.skillCatalogRef,
    });
    if (!installed.success || !installed.skillId) throw new Error('Skill download returned no installable package.');
    return installed;
  }

  if (item.marketplaceCatalogId && item.marketplaceCatalogVersion && (item.type === 'agent' || item.type === 'line')) {
    const entry = await dispatch.downloadPackage({
      id: item.marketplaceCatalogId,
      version: item.marketplaceCatalogVersion,
    });
    return dispatch.importPackage(entry.packageJson);
  }

  if (item.marketplaceCatalogId && item.marketplaceCatalogVersion && item.type === 'hook') {
    if (!dispatch.installDotAgentsHook) throw new Error('DotAgents hook installation is unavailable.');
    if (!dispatch.projectId) throw new Error('Select a project before installing a hook package.');
    const { packageJson } = await dispatch.downloadPackage({
      id: item.marketplaceCatalogId,
      version: item.marketplaceCatalogVersion,
    });
    // A bundle package ships a manifest plus its hook files; the manifest is
    // parsed server-side so the client never needs the YAML toolchain.
    if (typeof packageJson.bundle === 'string') {
      if (!dispatch.installHookBundle) throw new Error('Hook bundle installation is unavailable.');
      const files = packageJson.bundleFiles as Record<string, string> | undefined;
      const manifest = packageJson.bundleManifest as Record<string, unknown> | undefined;
      if (!files || !manifest) throw new Error('Hook bundle package is incomplete.');
      return dispatch.installHookBundle({
        projectId: dispatch.projectId,
        manifest,
        files,
        ...(dispatch.agentName ? { agentName: dispatch.agentName } : {}),
        source: `marketplace:${item.marketplaceCatalogId}@${item.marketplaceCatalogVersion}`,
      });
    }
    const entries = Array.isArray(packageJson.hooks)
      ? packageJson.hooks
      : typeof packageJson.yaml === 'string'
        ? [{ name: packageJson.name, yaml: packageJson.yaml }]
        : [];
    if (entries.length === 0) throw new Error('Hook package contains no YAML definition.');
    const installed: unknown[] = [];
    for (const [index, entry] of entries.entries()) {
      const hook = entry as { name?: unknown; yaml?: unknown };
      if (typeof hook.yaml !== 'string') throw new Error('Hook package contains an entry without YAML.');
      const rawName = String(hook.name ?? packageJson.name ?? item.title ?? `hook-${index + 1}`)
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '');
      installed.push(
        await dispatch.installDotAgentsHook({
          projectId: dispatch.projectId,
          name: `${rawName || `hook-${index + 1}`}.yaml`,
          yaml: hook.yaml,
        }),
      );
    }
    return installed.length === 1 ? installed[0] : installed;
  }

  if (item.marketplaceCatalogId && item.marketplaceCatalogVersion && item.type === 'plugin') {
    if (!dispatch.installGitPlugin) throw new Error('Plugin installation is unavailable.');
    return dispatch.installGitPlugin({
      id: item.marketplaceCatalogId,
      version: item.marketplaceCatalogVersion,
      scope: dispatch.projectId ? 'project' : 'personal',
      projectId: dispatch.projectId ?? null,
    });
  }

  if (item.marketplaceCatalogId && item.marketplaceCatalogVersion && (item.type === 'tool' || item.type === 'toolPack')) {
    const { packageJson, entry } = await dispatch.downloadPackage({
      id: item.marketplaceCatalogId,
      version: item.marketplaceCatalogVersion,
    });
    const definition = packageJson.artifact && typeof packageJson.artifact === 'object' ? (packageJson.artifact as Record<string, unknown>) : packageJson;
    const marketplaceSource = {
      type: 'marketplace',
      catalog: 'public',
      listingId: item.marketplaceCatalogId,
      digest: String((entry as { digest?: string }).digest ?? packageJson.digest).replace(/^sha256:/, ''),
    };
    const artifact = {
      ...Object.fromEntries(
        [
          'schemaVersion',
          'type',
          'ref',
          'name',
          'runtimeName',
          'description',
          'version',
          'inputSchema',
          'outputSchema',
          'executor',
          'permissions',
          'compatibility',
          'publisher',
          'tools',
        ].flatMap((key) => (key in definition ? [[key, definition[key]]] : [])),
      ),
      ref: String(definition.ref ?? packageJson.id),
      source: item.type === 'tool' ? marketplaceSource : undefined,
      ...(item.type === 'toolPack' && Array.isArray(definition.tools)
        ? {
            tools: definition.tools.map((tool) => ({
              ...(tool as object),
              source: marketplaceSource,
            })),
          }
        : {}),
    };
    if (item.type === 'tool')
      return dispatch.saveTool({
        projectId: dispatch.projectId ?? null,
        artifact,
        approve: false,
      });
    return dispatch.savePack({ projectId: dispatch.projectId ?? null, artifact });
  }

  throw new Error(uiText('console.this.marketplace.item.cannot.be.installed.a50287'));
}
