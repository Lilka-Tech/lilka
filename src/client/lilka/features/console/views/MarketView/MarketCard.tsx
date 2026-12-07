import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { marketplaceTypeIcon as kindIcon, marketplaceTypeLabel as kindLabel } from './marketplaceTypes';
import type { ListingSummary } from './types';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';

type MarketCardItem = ListingSummary & {
  sourceLabel?: string;
  installed?: boolean;
  installable?: boolean;
  active?: boolean;
  appearanceThemeId?: string;
  themePreviewTokens?: Record<string, string>;
  appearanceIconThemeId?: string;
  installUnavailableReason?: string;
};

export interface MarketCardProps {
  item: MarketCardItem;
  compact?: boolean;
  onOpen?: (item: MarketCardItem) => void;
  onInstall?: (item: MarketCardItem) => void;
}

const cardStyle: CSSProperties = {
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  padding: 12,
  boxShadow: 'var(--lk-sh-1)',
  display: 'flex',
  flexDirection: 'column',
  gap: 9,
  transition: 'box-shadow .15s, transform .12s',
  textAlign: 'left',
  width: '100%',
  minWidth: 0,
  overflow: 'clip',
  color: 'inherit',
};

const actionRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
  marginTop: 'auto',
};

function sellerLabel(sellerName: string | null): string {
  const normalized = sellerName?.trim();
  return normalized ? normalized : 'Marketplace';
}

/**
 * MarketCard — compact card rendering a single `ListingSummary`.
 * Mirrors mock `MarketCard` (marketplace.jsx:181-225). Rating / reviews /
 * verified / agents mock fields are *not* on the server schema —
 * we derive what we can (downloadCount → installs) and omit the rest.
 */
function isAppearanceItem(type: ListingSummary['type']): boolean {
  return type === 'theme' || type === 'iconTheme';
}

export function MarketCard({ item, compact, onOpen, onInstall }: MarketCardProps) {
  const isSelection = Boolean(item.appearanceThemeId || item.appearanceIconThemeId);
  const appearanceItem = isAppearanceItem(item.type);
  const installDisabled = item.active === true || (!isSelection && item.installed === true && !appearanceItem) || item.installable === false;
  const installLabel = item.active
    ? uiText('components.active.8263fd')
    : isSelection || (appearanceItem && item.installed)
      ? uiText('components.apply.4ac3b3')
      : item.installed
        ? uiText('components.installed.256806')
        : uiText('components.install.ccb19c');
  const seller = sellerLabel(item.sellerName);
  const previewLabel = uiText('console.open.preview.of.239394', { value0: item.title });
  const installActionLabel = `${installLabel} ${item.title}`;

  return (
    <article style={cardStyle} aria-label={uiText('console.marketplace.item.12f59d', { value0: item.title })}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
        <Chip
          tone={item.type === 'agency' ? 'accent' : 'default'}
          leftIcon={<Icon name={kindIcon(item.type)} size="sm" />}
          style={{ fontSize: 10, minHeight: 20 }}
        >
          {kindLabel(item.type)}
        </Chip>
        <div style={{ flex: 1, minWidth: 8 }} />
        {item.sourceLabel && <Chip style={{ fontSize: 10 }}>{item.sourceLabel}</Chip>}
      </div>
      <div style={{ minWidth: 0 }}>
        <h3 style={{ fontSize: 13.5, fontWeight: 650, lineHeight: 1.35, overflowWrap: 'anywhere', margin: 0 }}>{item.title}</h3>
        <Text as="div" size={11} tone="muted" style={{ marginTop: 1 }}>
          {uiText('components.by.0e4434')} {seller}
        </Text>
      </div>
      <div
        style={{
          fontSize: 12,
          color: 'var(--lk-fg-2)',
          lineHeight: 1.5,
          display: '-webkit-box',
          // biome-ignore lint/style/useNamingConvention: React CSS vendor-prefix property.
          WebkitLineClamp: compact ? 2 : 3,
          // biome-ignore lint/style/useNamingConvention: React CSS vendor-prefix property.
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
          overflowWrap: 'anywhere',
        }}
        title={item.description}
      >
        {item.description}
      </div>
      {!compact && item.type === 'agency' && (
        <Panel as="div" tone="muted" radius={6} style={{ padding: '8px 10px' }}>
          <Text as="span" size={11} tone="muted">{uiText('console.open.the.preview.to.inspect.the.steps.declared.by.66b110')}</Text>
        </Panel>
      )}
      {!compact && (item.type === 'theme' || item.type === 'iconTheme') && (
        <Panel as="div" tone="muted" radius={6} style={{
          padding: '8px 10px',
          display: 'flex',
          gap: 6,
        }}>
          <Icon name={kindIcon(item.type)} size="sm" style={{ color: 'var(--lk-accent)' }} />
          <Text as="span" size={11} tone="muted">
            {item.type === 'theme'
              ? item.themePreviewTokens
                ? uiText('console.color.preview.available.without.applying.the.theme.ef47dc')
                : uiText('console.visual.preview.unavailable.colors.are.not.available.locally.708e38')
              : uiText('console.icons.applied.to.the.code.explorer.7a1338')}
          </Text>
        </Panel>
      )}
      <Text as="div" size={11} tone="secondary" style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
      }}>
        <Text as="span" tone="muted" style={{
          display: 'flex',
          alignItems: 'center',
          gap: 3,
        }}>
          <Icon name="Download" size="sm" /> {item.downloadCount}
        </Text>
        <div style={{ flex: 1 }} />
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end', minWidth: 0 }}>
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
          {item.tags.slice(0, compact ? 1 : 2).map((t) => (
            <Chip key={`${item.id}-${t}`} style={{ fontSize: 10 }}>
              {t}
            </Chip>
          ))}
        </div>
      </Text>
      <div style={actionRowStyle}>
        <Button size="sm" leftIcon={<Icon name="Eye" size="sm" />} onClick={() => onOpen?.(item)} aria-label={previewLabel}>
          Preview
        </Button>
        <Button
          variant="primary"
          size="sm"
          leftIcon={<Icon name="Download" size="sm" />}
          onClick={() => onInstall?.(item)}
          disabled={installDisabled}
          title={item.installUnavailableReason}
          aria-label={installActionLabel}
        >
          {installLabel}
        </Button>
      </div>
    </article>
  );
}
