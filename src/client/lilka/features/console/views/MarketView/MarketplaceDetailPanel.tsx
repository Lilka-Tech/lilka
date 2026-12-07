import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { AgencyPublicPreviewPanel } from './AgencyPublicPreviewPanel';
import styles from './MarketplaceEditorial.module.css';
import { marketplaceTypeIcon as kindIcon, marketplaceTypeLabel as kindLabel } from './marketplaceTypes';
import type { MarketItem } from './types';
import { Inline } from '@/client/lilka/components/ui/layout';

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
            <Chip
              tone={item.type === 'agency' ? 'accent' : 'default'}
              leftIcon={<Icon name={kindIcon(item.type)} size="sm" />}
              style={{ fontSize: 10, minHeight: 20 }}
            >
              {kindLabel(item.type)}
            </Chip>
            {item.sourceLabel && <Chip style={{ fontSize: 10 }}>{item.sourceLabel}</Chip>}
            {item.active && (
              <Chip tone="ok" style={{ fontSize: 10 }}>
                {uiText('components.active.8263fd')}
              </Chip>
            )}
            {!item.active && item.installed && (
              <Chip tone="ok" style={{ fontSize: 10 }}>
                {uiText('components.installed.256806')}
              </Chip>
            )}
          </div>
          <p className={styles.heroDescription}>{item.description}</p>
          <div className={styles.heroAuthor}>
            {uiText('components.by.0e4434')} <b style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>{seller}</b>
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
          <p style={{ marginTop: 6, fontSize: 12, color: 'var(--lk-fg-3)' }}>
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
          </p>
        </section>
      )}

      {item.officialTools && item.officialTools.length > 0 && (
        <section className={styles.section}>
          <div className={styles.sectionLabel}>{uiText('marketplace.detail.includedTools', { count: item.officialTools.length })}</div>
          <div
            style={{
              display: 'grid',
              gap: 6,
              marginTop: 8,
              maxHeight: 280,
              overflowY: 'auto',
            }}
          >
            {item.officialTools.map((tool) => (
              <div
                key={tool.slug}
                style={{
                  padding: '8px 10px',
                  borderRadius: 6,
                  border: '1px solid var(--lk-border)',
                  background: 'var(--lk-bg)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                <Inline align="center" gap={6}>
                  <code style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg)' }}>{tool.name}</code>
                  {tool.readOnly && <Chip style={{ fontSize: 9.5, minHeight: 16 }}>{uiText('marketplace.detail.readOnly')}</Chip>}
                </Inline>
                <span style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.4 }}>{tool.description}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {item.installable === false && item.installUnavailableReason && <InlineStatus role="status">{item.installUnavailableReason}</InlineStatus>}
      <section className={styles.section}>
        <div className={styles.sectionLabel}>{uiText('console.package.details.0d150b')}</div>
        {item.marketplaceCatalogVersion && !item.detail && (
          <div style={{ marginTop: 8, fontSize: 12, color: 'var(--lk-fg-2)' }}>
            {uiText('console.version.432333')} {item.marketplaceCatalogVersion}
          </div>
        )}
        {item.tags.length > 0 && (
          <div
            style={{
              display: 'flex',
              gap: 5,
              flexWrap: 'wrap',
              marginTop: 4,
              minWidth: 0,
            }}
          >
            {item.tags.map((tag) => (
              <Chip
                key={tag}
                style={{
                  fontSize: 10,
                  maxWidth: '100%',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                title={tag}
              >
                {tag}
              </Chip>
            ))}
          </div>
        )}
      </section>

      {item.detail && (
        <section className={styles.section} aria-label={uiText('components.verified.listing.metadata.3c9223')}>
          <div className={styles.sectionLabel}>{uiText('components.listing.published.e16dcf')}</div>
          <div
            style={{
              display: 'grid',
              gap: 6,
              marginTop: 8,
              fontSize: 12,
              color: 'var(--lk-fg-3)',
            }}
          >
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

      {/* Flow preview for agencies */}
      {item.type === 'agency' && (
        <section
          style={{
            border: '1px solid var(--lk-border)',
            borderRadius: 8,
            padding: 12,
            background: 'var(--lk-bg)',
          }}
        >
          <AgencyPublicPreviewPanel catalogId={item.marketplaceCatalogId} version={item.marketplaceCatalogVersion} />
        </section>
      )}

      {/* Appearance preview */}
      {(item.type === 'theme' || item.type === 'iconTheme') && (
        <section
          style={{
            border: '1px solid var(--lk-border)',
            borderRadius: 8,
            padding: 12,
            background: 'var(--lk-bg)',
            display: 'flex',
            gap: 8,
            alignItems: 'center',
          }}
        >
          <Icon name={kindIcon(item.type)} size="sm" style={{ color: 'var(--lk-accent)' }} />
          <span style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>
            {item.type === 'theme'
              ? item.themePreviewTokens
                ? uiText('console.color.preview.available.without.applying.the.theme.ef47dc')
                : uiText('console.visual.preview.unavailable.colors.are.not.available.locally.708e38')
              : uiText('market.appearance.compatibility')}
          </span>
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
