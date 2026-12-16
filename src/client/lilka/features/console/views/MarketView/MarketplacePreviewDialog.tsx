import type { ReactNode } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { AgencyPublicPreviewPanel } from './AgencyPublicPreviewPanel';
import styles from './MarketplacePreviewDialog.module.css';
import { marketplaceTypeLabel as kindLabel, marketplaceTypeIcon } from './marketplaceTypes';
import { ThemePalettePreview } from './ThemePalettePreview';
import type { ListingSummary, OfficialHookPreview } from './types';

type MarketplacePreviewItem = ListingSummary & {
  sourceLabel?: string;
  marketplaceCatalogId?: string;
  marketplaceCatalogVersion?: string;
  installed?: boolean;
  installable?: boolean;
  active?: boolean;
  appearanceThemeId?: string;
  themePreviewTokens?: Record<string, string>;
  appearanceIconThemeId?: string;
  installUnavailableReason?: string;
  officialHookPackSlug?: string;
  officialHooks?: OfficialHookPreview[];
};

export interface MarketplacePreviewDialogProps {
  item: MarketplacePreviewItem;
  isInstalling?: boolean;
  installError?: string | null;
  onClose: () => void;
  onInstall: (item: MarketplacePreviewItem) => void;
}

export function MarketplacePreviewDialog({ item, isInstalling = false, installError, onClose, onInstall }: MarketplacePreviewDialogProps) {
  const isAppearanceSelection = Boolean(item.appearanceThemeId || item.appearanceIconThemeId);
  const appearanceItem = item.type === 'theme' || item.type === 'iconTheme';
  const unavailableMessage = installError ?? item.installUnavailableReason;
  const actionLabel = item.active
    ? uiText('components.active.8263fd')
    : isAppearanceSelection || (appearanceItem && item.installed)
      ? uiText('console.apply.appearance.f76ba9')
      : item.installed
        ? uiText('components.installed.256806')
        : item.type === 'theme' || item.type === 'iconTheme'
          ? uiText('console.install.and.apply.appearance.6eafce')
          : uiText('console.install.ca58f3', { value0: kindLabel(item.type) });
  const installDisabled =
    isInstalling || item.active === true || (!isAppearanceSelection && item.installed === true && !appearanceItem) || item.installable === false;
  const descriptionId = unavailableMessage || isInstalling ? 'marketplace-preview-status' : undefined;
  const sellerLabel = item.sellerName?.trim() || uiText('console.author.not.provided.b1e518');

  return (
    <Dialog
      open
      onClose={onClose}
      pending={isInstalling}
      width={720}
      describedById={descriptionId}
      title={
        <span className={styles.dialogTitle}>
          <Icon name={marketplaceTypeIcon(item.type)} size="sm" aria-hidden="true" />
          {uiText('components.preview.of.f67959')} {item.title}
        </span>
      }
      description={
        <span className={styles.dialogDescription}>
          {uiText('components.by.0e4434')} {sellerLabel}
          <Chip tone={item.type === 'line' ? 'accent' : 'default'} className={styles.chipMedium}>
            {kindLabel(item.type)}
          </Chip>
          {item.sourceLabel && <Chip className={styles.chipMedium}>{item.sourceLabel}</Chip>}
        </span>
      }
      footer={
        <>
          <Text as="div" size={12} weight={600} className={styles.footerSource} title={item.sourceLabel ?? kindLabel(item.type)}>
            {item.sourceLabel ?? kindLabel(item.type)}
          </Text>
          <Button size="sm" onClick={onClose} disabled={isInstalling}>
            {uiText('console.close.preview.f47a75')}
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Download" size="sm" />} onClick={() => onInstall(item)} disabled={installDisabled}>
            {isInstalling ? uiText('components.installing.de04ce') : actionLabel}
          </Button>
        </>
      }
    >
      <div className={styles.modalBody}>
        {item.type === 'theme' && <ThemePalettePreview tokens={item.themePreviewTokens} />}
        <div className={styles.previewGrid}>
          <Stack as="section" gap={8}>
            <div className={styles.label}>{uiText('console.public.description.4c74e2')}</div>
            <Text as="div" size={13} tone="secondary" className={styles.descriptionText}>
              {item.description}
            </Text>
            <div className={styles.tagsRow}>
              {item.tags.length > 0 ? (
                item.tags.map((tag) => (
                  <Chip key={tag} className={styles.tagChip} title={tag}>
                    {tag}
                  </Chip>
                ))
              ) : (
                <Chip className={styles.chipSmall}>{uiText('console.no.public.tags.61e0eb')}</Chip>
              )}
            </div>
          </Stack>

          {item.type === 'line' && (
            <Panel as="section" tone="muted" radius={8} padding={10}>
              <AgencyPublicPreviewPanel catalogId={item.marketplaceCatalogId} version={item.marketplaceCatalogVersion} />
            </Panel>
          )}

          {item.type === 'hook' && item.officialHooks && item.officialHooks.length > 0 && (
            <Panel as="section" tone="muted" radius={8} padding={10}>
              <Stack gap={8}>
                <div className={styles.label}>
                  {uiText('marketplace.hooks.includedPrefix')}
                  {item.officialHooks.length})
                </div>
                {item.officialHooks.map((hook) => (
                  <div key={hook.slug} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text as="span" size={12} weight={600}>
                        {hook.name}
                      </Text>
                      <Chip className={`lk-mono ${styles.chipSmall}`}>{hook.event}</Chip>
                    </div>
                    <Text as="span" size={12} tone="muted">
                      {hook.description}
                    </Text>
                  </div>
                ))}
              </Stack>
            </Panel>
          )}
        </div>

        <div className={styles.metricGrid}>
          <Metric label={uiText('components.usage.2483c7')} value={item.downloadCount} detail={uiText('console.installs.0853da')} />
          <Metric label={uiText('console.comments.6fe305')} value={0} detail={uiText('console.none.published.a9c109')} />
          <Metric label={uiText('components.source.d8ecad')} value={item.sourceLabel ?? kindLabel(item.type)} detail={kindLabel(item.type)} />
        </div>

        <div className={styles.protectedNote}>
          <Icon name="Lock" size="sm" />
          <span>{uiText('console.the.preview.shows.public.information.only.internal.prompts.credentials.a6fd43')}</span>
        </div>

        <Stack as="section" gap={8}>
          <div className={styles.label}>{uiText('console.public.comments.e88446')}</div>
          <Panel as="div" tone="muted" radius={8} padding={12} className={styles.commentsPanel}>
            {uiText('console.no.public.comments.on.this.listing.d07459')}
          </Panel>
        </Stack>

        {isInstalling && (
          <div id="marketplace-preview-status">
            <InlineStatus icon="Download" compact>
              {uiText('console.installing.this.package.the.preview.stays.open.until.the.96fa44')}
            </InlineStatus>
          </div>
        )}
        {!isInstalling && unavailableMessage && (
          <div id="marketplace-preview-status">
            <InlineStatus
              tone={installError ? 'error' : 'warning'}
              title={installError ? uiText('console.could.not.install.2684cb') : uiText('console.installation.unavailable.425702')}
              compact
            >
              {unavailableMessage}
            </InlineStatus>
          </div>
        )}
      </div>
    </Dialog>
  );
}

function Metric({ label, value, detail }: { label: string; value: ReactNode; detail: string }) {
  return (
    <div className={styles.metric}>
      <div className={styles.label}>{label}</div>
      <Text as="div" size={16} className={styles.metricValue} title={String(value)}>
        {value}
      </Text>
      <Text as="div" size={11} tone="muted" className={styles.metricDetail}>
        {detail}
      </Text>
    </div>
  );
}
