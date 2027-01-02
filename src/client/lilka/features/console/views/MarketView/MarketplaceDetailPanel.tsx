import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { AgencyPublicPreviewPanel } from './AgencyPublicPreviewPanel';
import styles from './MarketplaceEditorial.module.css';
import { isAppearanceType, marketplaceTypeIcon as kindIcon, marketplaceTypeLabel as kindLabel } from './marketplaceTypes';
import { marketItemOrigin } from './marketView.mappers';
import { ThemePalettePreview } from './ThemePalettePreview';
import type { MarketItem, MarketProjectOption, MarketScopeKind } from './types';

export interface MarketplaceDetailPanelProps {
  item: MarketItem;
  isInstalling: boolean;
  installError: string | null;
  onPreview: (item: MarketItem) => void;
  onInstall?: (item: MarketItem) => void;
  onRemove?: (item: MarketItem) => void;
  activeScope?: MarketScopeKind;
  activeProjectId?: string | null;
  projects?: readonly MarketProjectOption[];
  onScopeChange?: (projectId: string | null) => void;
  hookInstallAgent?: string;
  onHookInstallAgentChange?: (agentName: string) => void;
  agents?: ReadonlyArray<{ id: string; name: string }>;
}

type DiskManifestEntry = {
  path: string;
  note: string;
};

function packageSlug(item: MarketItem): string {
  const raw = item.officialHookPackSlug ?? item.officialPackSlug ?? item.marketplaceCatalogId ?? item.artifactRef ?? item.title;
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9._/-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'package'
  );
}

function scopeRoot(scope: MarketScopeKind): string {
  return scope === 'project' ? '.agents' : '~/.agents';
}

function resolveEnvKeys(item: MarketItem): string[] {
  const keys = new Set<string>();
  for (const envVar of item.requiredEnvVars ?? []) {
    const trimmed = envVar.trim();
    if (trimmed) keys.add(trimmed);
  }
  const permissions = item.detail?.permissions ?? {};
  for (const [key, value] of Object.entries(permissions)) {
    if (key.toLowerCase().includes('env') || key.toLowerCase().includes('secret') || key.toLowerCase().includes('credential')) {
      if (Array.isArray(value)) {
        for (const entry of value) {
          if (typeof entry === 'string' && entry.trim()) keys.add(entry.trim());
        }
      } else {
        keys.add(key);
      }
    }
  }
  return [...keys];
}

function shouldShowEnvIsolation(item: MarketItem, envKeys: string[]): boolean {
  if (isAppearanceType(item.type)) return false;
  if (envKeys.length > 0) return true;
  if (item.type === 'tool' || item.type === 'toolPack' || item.type === 'plugin') return true;
  return item.tags.some((tag) => ['env', 'secrets', 'secret', 'api', 'mcp', 'scripts'].includes(tag.toLowerCase()));
}

function buildDiskManifest(item: MarketItem, scope: MarketScopeKind, showEnv: boolean): DiskManifestEntry[] {
  const root = scopeRoot(scope);
  const slug = packageSlug(item);
  const entries: DiskManifestEntry[] = [];

  if (item.type === 'skill') {
    entries.push(
      { path: `${root}/skills/${slug}/SKILL.md`, note: uiText('marketplace.manifest.skillMdNote') },
      { path: `${root}/skills/${slug}/scripts/*`, note: uiText('marketplace.manifest.skillScriptsNote') },
      { path: `${root}/skills/${slug}/lilka.tool.yaml`, note: uiText('marketplace.manifest.skillToolYamlNote') },
    );
  } else if (item.type === 'tool' || item.type === 'toolPack') {
    entries.push({ path: `${root}/tools/${slug}/`, note: uiText('marketplace.manifest.toolNote') });
  } else if (item.type === 'hook') {
    entries.push({ path: `${root}/hooks/${slug}/`, note: uiText('marketplace.manifest.hookNote') });
  } else if (item.type === 'agent') {
    entries.push({ path: `${root}/agents/${slug}.md`, note: uiText('marketplace.manifest.agentNote') });
  } else if (item.type === 'line') {
    entries.push({ path: `${root}/lines/${slug}.yaml`, note: uiText('marketplace.manifest.lineNote') });
  } else if (item.type === 'plugin') {
    entries.push({ path: `${root}/plugins/${slug}/plugin.json`, note: uiText('marketplace.manifest.pluginNote') });
  } else {
    entries.push({ path: `lilka://appearance/${item.type}/${slug}`, note: uiText('marketplace.manifest.appearanceNote') });
  }

  if (showEnv) {
    entries.push({
      path: `${root}/.env.example`,
      note: uiText('marketplace.env.title'),
    });
  }

  return entries;
}

function scopeStatusLabel(item: MarketItem): string {
  const scopes = item.installedScopes ?? (item.installed ? ['user'] : []);
  const hasUser = scopes.includes('user');
  const hasProject = scopes.includes('project');
  if (hasUser && hasProject) return uiText('marketplace.scope.installedInBoth');
  if (hasProject) return uiText('marketplace.scope.installedInProject');
  if (hasUser) return uiText('marketplace.scope.installedInUser');
  return uiText('marketplace.scope.notInstalledInScope');
}

export function MarketplaceDetailPanel({
  item,
  isInstalling,
  installError,
  onPreview,
  onInstall,
  onRemove,
  activeScope = 'user',
  activeProjectId = null,
  projects = [],
  onScopeChange,
  hookInstallAgent = '',
  onHookInstallAgentChange,
  agents = [],
}: MarketplaceDetailPanelProps) {
  const [diffItemId, setDiffItemId] = useState<string | null>(null);
  const diffOpen = diffItemId === item.id;

  const appearance = isAppearanceType(item.type);
  const origin = marketItemOrigin(item);
  const originLabel = origin === 'official' ? uiText('marketplace.origin.official') : uiText('marketplace.origin.community');
  const envKeys = resolveEnvKeys(item);
  const showEnv = shouldShowEnvIsolation(item, envKeys);
  const manifestEntries = buildDiskManifest(item, activeScope, showEnv);
  const canUninstall = Boolean(onRemove && item.installed && item.removalTarget && !item.versionChangeAvailable);
  const canViewDiff = Boolean(item.installed || item.versionChangeAvailable);
  const requiresProject =
    !appearance &&
    (item.type === 'agent' || item.type === 'line' || Boolean(item.paidListingVersionId) || (item.type === 'hook' && !item.officialHookPackSlug));

  const primaryInstallDisabled =
    isInstalling || item.active === true || (item.installed === true && item.versionChangeAvailable !== true && !appearance) || item.installable === false;

  const primaryInstallLabel = item.active
    ? uiText('components.active.8263fd')
    : item.versionChangeAvailable
      ? uiText('console.change.version.57374e')
      : item.installed
        ? appearance
          ? uiText('components.apply.4ac3b3')
          : uiText('components.installed.256806')
        : uiText('components.install.ccb19c');

  return (
    <div className={styles.detail}>
      {/* Header + 2-line summary + primary actions */}
      <section className={styles.inspectorHeader} aria-label={uiText('console.details.of.5b3951', { value0: item.title })}>
        <div className={styles.inspectorHeaderTop}>
          <div className={styles.inspectorIdentity}>
            <div className={styles.inspectorGlyph} aria-hidden="true">
              <Icon name={kindIcon(item.type)} size="sm" />
            </div>
            <div className={styles.inspectorTitleBlock}>
              <div className={styles.inspectorTitleRow}>
                <h2 className={styles.inspectorTitle}>{item.title}</h2>
                {item.marketplaceCatalogVersion && <span className={styles.inspectorVersion}>v{item.marketplaceCatalogVersion}</span>}
              </div>
              <div className={styles.inspectorMetaLine}>
                <span>{kindLabel(item.type)}</span>
                <span aria-hidden="true">·</span>
                <span>{item.openVsxId ? 'Open VSX' : originLabel}</span>
                {item.active ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className={styles.inspectorStatusInline}>{uiText('components.active.8263fd')}</span>
                  </>
                ) : item.installed ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className={styles.inspectorStatusInline}>{uiText('components.installed.256806')}</span>
                  </>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        <p className={styles.inspectorSummary} title={item.description}>
          {item.description}
        </p>

        <div className={styles.inspectorActions}>
          {onInstall && (!canUninstall || (appearance && !item.active)) && (
            <Button variant="primary" size="sm" leftIcon={<Icon name="Download" size="sm" />} onClick={() => onInstall(item)} disabled={primaryInstallDisabled}>
              {primaryInstallLabel}
            </Button>
          )}
          {canUninstall && onRemove && (
            <Button size="sm" leftIcon={<Icon name="Trash" size="sm" />} onClick={() => onRemove(item)} className={styles.dangerText}>
              {appearance ? uiText('chat.remove.4bd4ea') : uiText('marketplace.action.uninstall')}
            </Button>
          )}
          {canViewDiff && (
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<Icon name="InspectFile" size="sm" />}
              onClick={() => setDiffItemId((current) => (current === item.id ? null : item.id))}
            >
              {diffOpen ? uiText('marketplace.action.hideDiff') : uiText('marketplace.action.viewDiff')}
            </Button>
          )}
          <Button size="sm" variant="ghost" leftIcon={<Icon name="Eye" size="sm" />} onClick={() => onPreview(item)}>
            Preview
          </Button>
        </div>
      </section>

      {/* Inline status / errors */}
      {isInstalling && (
        <InlineStatus icon="Download" compact>
          {uiText('components.installing.marketplace.package.6c0392')}
        </InlineStatus>
      )}
      {!isInstalling && installError && (
        <InlineStatus tone="error" compact role="alert">
          {installError}
        </InlineStatus>
      )}
      {item.installable === false && item.installUnavailableReason && <InlineStatus role="status">{item.installUnavailableReason}</InlineStatus>}

      {/* Inline diff drawer when View diff is toggled */}
      {diffOpen && canViewDiff && (
        <section className={styles.diffPanel} aria-label={uiText('marketplace.diff.title')}>
          <div className={styles.sectionLabel}>{uiText('marketplace.diff.title')}</div>
          <Text as="p" size={11} tone="secondary" style={{ margin: 0 }}>
            {item.versionChangeAvailable
              ? uiText('marketplace.diff.versionChange', { version: item.marketplaceCatalogVersion ?? 'latest' })
              : uiText('marketplace.diff.upToDate', { version: item.marketplaceCatalogVersion ?? 'latest' })}
          </Text>
          <div className={styles.diffGrid}>
            <span className={styles.diffKey}>{uiText('marketplace.diff.catalogVersion')}</span>
            <span className={styles.diffValue}>{item.marketplaceCatalogVersion ?? '—'}</span>
            {item.paidDigest && (
              <>
                <span className={styles.diffKey}>SHA-256</span>
                <span className={styles.diffValue}>{item.paidDigest.slice(0, 16)}…</span>
              </>
            )}
            <span className={styles.diffKey}>{uiText('marketplace.diff.targetPath')}</span>
            <span className={styles.diffValue}>{manifestEntries[0]?.path ?? '—'}</span>
          </div>
        </section>
      )}

      {/* Install Scope (Capabilities vs Appearance) */}
      <section className={styles.section}>
        <div className={styles.sectionLabel}>{uiText('marketplace.scope.label')}</div>
        {appearance ? (
          <div className={styles.appearanceSection}>
            <Text as="p" size={11} tone="muted" style={{ margin: 0 }}>
              {uiText('marketplace.scope.appearanceLocal')}
            </Text>
            {item.type === 'theme' ? (
              <ThemePalettePreview tokens={item.themePreviewTokens} />
            ) : (
              <Text as="span" size={11} tone="muted">
                {uiText('market.appearance.compatibility')}
              </Text>
            )}
          </div>
        ) : (
          <div className={styles.fileCard}>
            {onScopeChange && (
              <div className={styles.scopeRow}>
                <fieldset className={styles.scopeButtons} aria-label={uiText('marketplace.scope.label')}>
                  <button
                    type="button"
                    aria-pressed={activeScope === 'user'}
                    onClick={() => onScopeChange(null)}
                    className={`${styles.scopeButton}${activeScope === 'user' ? ` ${styles.scopeButtonActive}` : ''}`}
                  >
                    {uiText('marketplace.scope.user')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={activeScope === 'project'}
                    disabled={projects.length === 0}
                    onClick={() => {
                      const targetProjectId = activeProjectId ?? projects[0]?.id ?? null;
                      if (targetProjectId) onScopeChange(targetProjectId);
                    }}
                    className={`${styles.scopeButton}${activeScope === 'project' ? ` ${styles.scopeButtonActive}` : ''}`}
                  >
                    {uiText('marketplace.scope.projectLabel')}
                  </button>
                </fieldset>
                {activeScope === 'project' && projects.length > 0 && (
                  <select
                    className={`lk-select lk-control-compact ${styles.compactSelect} ${styles.scopeSelect}`}
                    value={activeProjectId ?? ''}
                    onChange={(event) => onScopeChange(event.target.value || null)}
                    aria-label={uiText('marketplace.publish.project.label')}
                  >
                    {projects.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            <div className={styles.scopeMeta}>
              <span>{scopeStatusLabel(item)}</span>
              <span className={styles.scopePrecedence}>{uiText('marketplace.scope.precedence')}</span>
              {requiresProject && activeScope === 'user' && <span>{uiText('marketplace.scope.projectRequired')}</span>}
            </div>

            {item.type === 'hook' && onHookInstallAgentChange && (
              <label className={styles.hookAgentField}>
                <span className={styles.hookAgentLabel}>{uiText('marketplace.hooks.bindAgentOptional')}</span>
                <select
                  className={`lk-select lk-control-compact ${styles.compactSelect}`}
                  value={hookInstallAgent}
                  onChange={(event) => onHookInstallAgentChange(event.target.value)}
                >
                  <option value="">{uiText('marketplace.hooks.projectScope')}</option>
                  {agents.map((agent) => (
                    <option key={agent.id} value={agent.name}>
                      {agent.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
      </section>

      {/* Disk Manifest */}
      <section className={styles.section}>
        <div className={styles.sectionLabel}>{uiText('marketplace.manifest.title')}</div>
        <ul className={styles.manifestList}>
          {manifestEntries.map((entry) => (
            <li key={entry.path} className={styles.manifestRow}>
              <code className={styles.manifestPath}>{entry.path}</code>
              <span className={styles.manifestNote}>{entry.note}</span>
            </li>
          ))}
        </ul>
        {item.type === 'skill' && item.installed && <Link to="/console/intelligence/catalog">{uiText('market.skill.manageInstalled')}</Link>}
      </section>

      {/* Included Hooks */}
      {item.officialHooks && item.officialHooks.length > 0 && (
        <section className={styles.section}>
          <div className={styles.sectionLabel}>
            {uiText('marketplace.hooks.includedPrefix')}
            {item.officialHooks.length})
          </div>
          <div className={styles.toolList}>
            {item.officialHooks.map((hook) => (
              <div key={hook.slug} className={styles.toolItem}>
                <Inline align="center" gap={6} wrap>
                  <code className={styles.toolName}>{hook.name}</code>
                  <Chip className={`lk-mono ${styles.toolBadge}`}>{hook.event}</Chip>
                </Inline>
                <Text as="span" tone="muted" leading={1.4} className={styles.toolDescription}>
                  {hook.description}
                </Text>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Included Tools */}
      {item.officialTools && item.officialTools.length > 0 && (
        <section className={styles.section}>
          <div className={styles.sectionLabel}>{uiText('marketplace.detail.includedTools', { count: item.officialTools.length })}</div>
          <div className={styles.toolList}>
            {item.officialTools.map((tool) => (
              <div key={tool.slug} className={styles.toolItem}>
                <Inline align="center" gap={6}>
                  <code className={styles.toolName}>{tool.name}</code>
                  {tool.readOnly && <Chip className={styles.toolBadge}>{uiText('marketplace.detail.readOnly')}</Chip>}
                </Inline>
                <Text as="span" tone="muted" leading={1.4} className={styles.toolDescription}>
                  {tool.description}
                </Text>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Environment & Secrets Isolation (.env / .env.example) */}
      {showEnv && (
        <section className={styles.envBox} aria-label={uiText('marketplace.env.title')}>
          <div className={styles.envHeader}>
            <Icon name="Lock" size="sm" />
            <span>{uiText('marketplace.env.title')}</span>
          </div>
          <p className={styles.envText}>{uiText('marketplace.env.description')}</p>
          {envKeys.length > 0 && (
            <>
              <Text as="span" size={10} tone="muted">
                {uiText('marketplace.env.declaredKeys')}
              </Text>
              <div className={styles.envKeys}>
                {envKeys.map((key) => (
                  <code key={key} className={styles.monoTag}>
                    {key}
                  </code>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* Line Workflow Preview */}
      {item.type === 'line' && (
        <section className={styles.previewSection}>
          <AgencyPublicPreviewPanel catalogId={item.marketplaceCatalogId} version={item.marketplaceCatalogVersion} />
        </section>
      )}

      {/* Paid / Verified Metadata */}
      {item.detail && (
        <section className={styles.section} aria-label={uiText('components.verified.listing.metadata.3c9223')}>
          <div className={styles.sectionLabel}>{uiText('components.listing.published.e16dcf')}</div>
          <div className={styles.detailMeta}>
            <span>
              {uiText('console.version.432333')} {item.detail.version}
            </span>
            <span>
              {uiText('console.license.aad824')} {item.detail.licenseCode}
            </span>
            <span title={item.detail.digest}>SHA-256: {item.detail.digest.slice(0, 16)}…</span>
            <span>
              {uiText('console.available.versions.fe8bf3')} {item.detail.availableVersions.join(', ') || item.detail.version}
            </span>
            <span>
              {uiText('console.declared.permissions.e47a4d')}{' '}
              {Object.keys(item.detail.permissions).length ? Object.keys(item.detail.permissions).join(', ') : uiText('console.none.815c88')}
            </span>
          </div>
        </section>
      )}

      {/* Quiet tags */}
      {item.tags.length > 0 && (
        <section className={styles.section}>
          <div className={styles.tagRow}>
            {item.tags.map((tag) => (
              <span key={tag} className={styles.tagPill}>
                {tag}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Protected note */}
      <div className={styles.protectedNote}>
        <Icon name="Lock" size="sm" />
        <span>{uiText('console.the.public.preview.does.not.expose.prompts.steps.commands.fdf595')}</span>
      </div>
    </div>
  );
}
