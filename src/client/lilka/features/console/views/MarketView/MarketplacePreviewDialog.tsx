import type { CSSProperties, ReactNode } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { AgencyPublicPreviewPanel } from './AgencyPublicPreviewPanel';
import { marketplaceTypeLabel as kindLabel, marketplaceTypeIcon } from './marketplaceTypes';
import { ThemePalettePreview } from './ThemePalettePreview';
import type { ListingSummary } from './types';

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
};

export interface MarketplacePreviewDialogProps {
  item: MarketplacePreviewItem;
  isInstalling?: boolean;
  installError?: string | null;
  onClose: () => void;
  onInstall: (item: MarketplacePreviewItem) => void;
}

const labelStyle: CSSProperties = {
  fontSize: 10.5,
  color: 'var(--lk-fg-4)',
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  fontWeight: 600,
  overflowWrap: 'anywhere',
};

const metricGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 148px), 1fr))',
  gap: 10,
};

const metricStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: '10px 12px',
  background: 'var(--lk-bg-2)',
};

const protectedStyle: CSSProperties = {
  border: '1px dashed var(--lk-border-strong)',
  borderRadius: 8,
  padding: 12,
  background: 'var(--lk-bg-2)',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  color: 'var(--lk-fg-3)',
  fontSize: 12,
  lineHeight: 1.45,
  minWidth: 0,
  overflowWrap: 'anywhere',
};

const modalBodyStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
};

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
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <Icon name={marketplaceTypeIcon(item.type)} size="sm" aria-hidden="true" />
          {uiText('components.preview.of.f67959')} {item.title}
        </span>
      }
      description={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {uiText('components.by.0e4434')} {sellerLabel}
          <Chip tone={item.type === 'agency' ? 'accent' : 'default'} style={{ fontSize: 10, height: 18 }}>
            {kindLabel(item.type)}
          </Chip>
          {item.sourceLabel && <Chip style={{ fontSize: 10, height: 18 }}>{item.sourceLabel}</Chip>}
        </span>
      }
      footer={
        <>
          <div
            style={{
              marginRight: 'auto',
              fontSize: 12,
              fontWeight: 600,
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={item.sourceLabel ?? kindLabel(item.type)}
          >
            {item.sourceLabel ?? kindLabel(item.type)}
          </div>
          <Button size="sm" onClick={onClose} disabled={isInstalling}>
            {uiText('console.close.preview.f47a75')}
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Download" size="sm" />} onClick={() => onInstall(item)} disabled={installDisabled}>
            {isInstalling ? uiText('components.installing.de04ce') : actionLabel}
          </Button>
        </>
      }
    >
      <div style={modalBodyStyle}>
        {item.type === 'theme' && <ThemePalettePreview tokens={item.themePreviewTokens} />}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr',
            gap: 14,
            alignItems: 'stretch',
          }}
        >
          <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={labelStyle}>{uiText('console.public.description.4c74e2')}</div>
            <div style={{ fontSize: 13, color: 'var(--lk-fg-2)', lineHeight: 1.55, overflowWrap: 'anywhere' }}>{item.description}</div>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 4, minWidth: 0 }}>
              {item.tags.length > 0 ? (
                item.tags.map((tag) => (
                  <Chip key={tag} style={{ fontSize: 10, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }} title={tag}>
                    {tag}
                  </Chip>
                ))
              ) : (
                <Chip style={{ fontSize: 10 }}>{uiText('console.no.public.tags.61e0eb')}</Chip>
              )}
            </div>
          </section>

          {item.type === 'agency' && (
            <section style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 10, background: 'var(--lk-bg-2)' }}>
              <AgencyPublicPreviewPanel catalogId={item.marketplaceCatalogId} version={item.marketplaceCatalogVersion} />
            </section>
          )}
        </div>

        <div style={metricGridStyle}>
          <Metric label={uiText('components.usage.2483c7')} value={item.downloadCount} detail={uiText('console.installs.0853da')} />
          <Metric label={uiText('console.comments.6fe305')} value={0} detail={uiText('console.none.published.a9c109')} />
          <Metric label={uiText('components.source.d8ecad')} value={item.sourceLabel ?? kindLabel(item.type)} detail={kindLabel(item.type)} />
        </div>

        <div style={protectedStyle}>
          <Icon name="Lock" size="sm" />
          <span>{uiText('console.the.preview.shows.public.information.only.internal.prompts.credentials.a6fd43')}</span>
        </div>

        <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={labelStyle}>{uiText('console.public.comments.e88446')}</div>
          <div
            style={{
              border: '1px solid var(--lk-border)',
              borderRadius: 8,
              padding: 12,
              color: 'var(--lk-fg-3)',
              fontSize: 12,
              background: 'var(--lk-bg-2)',
            }}
          >
            {uiText('console.no.public.comments.on.this.listing.d07459')}
          </div>
        </section>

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
    <div style={metricStyle}>
      <div style={labelStyle}>{label}</div>
      <div
        style={{ fontSize: 16, fontWeight: 650, marginTop: 5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}
        title={String(value)}
      >
        {value}
      </div>
      <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 1, overflowWrap: 'anywhere' }}>{detail}</div>
    </div>
  );
}
