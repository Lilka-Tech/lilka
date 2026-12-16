import type { ReactNode } from 'react';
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
import { marketplaceTypeIcon as kindIcon, marketplaceTypeLabel as kindLabel } from './marketplaceTypes';
import type { MarketItem } from './types';

export interface MarketplaceDetailPanelProps {
  item: MarketItem;
  isInstalling: boolean;
  installError: string | null;
  onPreview: (item: MarketItem) => void;
}

export function MarketplaceDetailPanel({ item, isInstalling, installError, onPreview }: MarketplaceDetailPanelProps) {
  const seller = item.sellerName?.trim() || 'Marketplace';

  return (
    <div className={styles.detail}>
      <section className={styles.hero} aria-label={uiText('console.details.of.5b3951', { value0: item.title })}>
        <div className={styles.heroGlyph}>
          <Icon name={kindIcon(item.type)} size="md" />
        </div>
        <div className={styles.heroCopy}>
          <div className={styles.heroEyebrow}>
            <Chip tone={item.type === 'line' ? 'accent' : 'default'} leftIcon={<Icon name={kindIcon(item.type)} size="sm" />} className={styles.detailChip}>
              {kindLabel(item.type)}
            </Chip>
            {item.sourceLabel && <Chip className={styles.detailChipTight}>{item.sourceLabel}</Chip>}
            {item.active && (
              <Chip tone="ok" className={styles.detailChipTight}>
                {uiText('components.active.8263fd')}
              </Chip>
            )}
            {!item.active && item.installed && (
              <Chip tone="ok" className={styles.detailChipTight}>
                {uiText('components.installed.256806')}
              </Chip>
            )}
          </div>
          <p className={styles.heroDescription}>{item.description}</p>
          <div className={styles.heroAuthor}>
            {uiText('components.by.0e4434')} <b className={styles.heroSeller}>{seller}</b>
          </div>
        </div>
        <div>
          <Button size="sm" leftIcon={<Icon name="Eye" size="sm" />} onClick={() => onPreview(item)}>
            Preview
          </Button>
        </div>
      </section>

      {/* Status messages */}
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

      {item.type === 'skill' && (
        <section className={styles.section}>
          <p>{uiText('market.skill.personalDestination')}</p>
          {item.installed && <Link to="/console/intelligence/catalog">{uiText('market.skill.manageInstalled')}</Link>}
        </section>
      )}

      {(item.type === 'tool' || item.type === 'toolPack') && (
        <section className={styles.section}>
          <div className={styles.sectionLabel}>{uiText('marketplace.detail.destination.title')}</div>
          <Text as="p" size={12} tone="muted" className={styles.destinationText}>
            {uiText('marketplace.detail.destination.global')}{' '}
            <code>
              {uiText('paths.userAgentsTools')}
              {item.officialPackSlug ?? item.artifactRef ?? 'pack'}/
            </code>{' '}
            {uiText('marketplace.detail.destination.project')}{' '}
            <code>
              {uiText('paths.dotAgentsTools')}
              {item.officialPackSlug ?? item.artifactRef ?? 'pack'}/
            </code>
            {uiText('marketplace.detail.destination.workshop')}
          </Text>
        </section>
      )}

      {item.type === 'hook' && item.officialHookPackSlug && (
        <section className={styles.section}>
          <div className={styles.sectionLabel}>{uiText('marketplace.detail.destination.title')}</div>
          <Text as="p" size={12} tone="muted" className={styles.destinationText}>
            {uiText('marketplace.detail.destination.global')}{' '}
            <code>
              {'~/.agents/hooks/'}
              {item.officialHookPackSlug}/
            </code>{' '}
            {uiText('marketplace.detail.destination.project')}{' '}
            <code>
              {'.agents/hooks/'}
              {item.officialHookPackSlug}/
            </code>{' '}
            {uiText('marketplace.hooks.editableInHarness')}
          </Text>
        </section>
      )}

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

      {item.installable === false && item.installUnavailableReason && <InlineStatus role="status">{item.installUnavailableReason}</InlineStatus>}
      <section className={styles.section}>
        <div className={styles.sectionLabel}>{uiText('console.package.details.0d150b')}</div>
        {item.marketplaceCatalogVersion && !item.detail && (
          <Text as="div" size={12} tone="secondary" className={styles.versionText}>
            {uiText('console.version.432333')} {item.marketplaceCatalogVersion}
          </Text>
        )}
        {item.tags.length > 0 && (
          <div className={styles.tagRow}>
            {item.tags.map((tag) => (
              <Chip key={tag} className={styles.tagChip} title={tag}>
                {tag}
              </Chip>
            ))}
          </div>
        )}
      </section>

      {item.detail && (
        <section className={styles.section} aria-label={uiText('components.verified.listing.metadata.3c9223')}>
          <div className={styles.sectionLabel}>{uiText('components.listing.published.e16dcf')}</div>
          <Text as="div" size={12} tone="muted" className={styles.detailMeta}>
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
          </Text>
        </section>
      )}

      {/* Flow preview for lines */}
      {item.type === 'line' && (
        <section className={styles.previewSection}>
          <AgencyPublicPreviewPanel catalogId={item.marketplaceCatalogId} version={item.marketplaceCatalogVersion} />
        </section>
      )}

      {/* Appearance preview */}
      {(item.type === 'theme' || item.type === 'iconTheme') && (
        <section className={styles.appearanceSection}>
          <Icon name={kindIcon(item.type)} size="sm" className={styles.appearanceIcon} />
          <Text as="span" size={12} tone="muted">
            {item.type === 'theme'
              ? item.themePreviewTokens
                ? uiText('console.color.preview.available.without.applying.the.theme.ef47dc')
                : uiText('console.visual.preview.unavailable.colors.are.not.available.locally.708e38')
              : uiText('market.appearance.compatibility')}
          </Text>
        </section>
      )}

      {/* Metrics */}
      <div className={styles.metricStrip}>
        <Metric label={uiText('console.installs.c6b7e0')} value={item.downloadCount} detail="total" />
        <Metric label={uiText('components.source.d8ecad')} value={item.sourceLabel ?? kindLabel(item.type)} detail={kindLabel(item.type)} />
      </div>

      {/* Protected note */}
      <div className={styles.protectedNote}>
        <Icon name="Lock" size="sm" />
        <span>{uiText('console.the.public.preview.does.not.expose.prompts.steps.commands.fdf595')}</span>
      </div>
    </div>
  );
}

function Metric({ label, value, detail }: { label: string; value: ReactNode; detail: string }) {
  return (
    <div className={styles.metric}>
      <div className={styles.sectionLabel}>{label}</div>
      <div className={styles.metricValue} title={String(value)}>
        {value}
      </div>
      <div className={styles.metricDetail}>{detail}</div>
    </div>
  );
}
