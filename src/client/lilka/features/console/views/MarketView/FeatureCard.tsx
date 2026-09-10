import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { t as uiText } from '@/client/lilka/i18n';
import type { ListingSummary } from './types';

type FeatureCardItem = ListingSummary & {
  installed?: boolean;
  installable?: boolean;
  active?: boolean;
  appearanceThemeId?: string;
  appearanceIconThemeId?: string;
};

export interface FeatureCardProps {
  item: FeatureCardItem;
  onOpen?: (item: FeatureCardItem) => void;
  onInstall?: (item: FeatureCardItem) => void;
}

const cardStyle: CSSProperties = {
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 12,
  padding: 16,
  boxShadow: 'var(--lk-sh-1)',
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  position: 'relative',
  minWidth: 0,
  overflow: 'clip',
};

const actionRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
  marginTop: 4,
  position: 'relative',
};

function kindIcon(kind: ListingSummary['type']): IconName {
  if (kind === 'agency') return 'Agency';
  if (kind === 'agent') return 'Agents';
  if (kind === 'theme') return 'Settings';
  if (kind === 'iconTheme') return 'File';
  return 'Sparkles';
}

function kindLabel(kind: ListingSummary['type']): string {
  if (kind === 'agency') return uiText('console.agency.bb858c');
  if (kind === 'agent') return uiText('components.agent.168fed');
  if (kind === 'theme') return uiText('components.theme.ed63f7');
  if (kind === 'iconTheme') return uiText('console.icons.dbc999');
  return 'skill';
}

function sellerLabel(sellerName: string | null): string {
  const normalized = sellerName?.trim();
  return normalized ? normalized : 'Marketplace';
}

/**
 * FeatureCard — large hero-style marketplace card for the weekly highlight row.
 * Mirrors mock `FeatureCard` (marketplace.jsx:131-179). Server schema lacks
 * rating / reviews / verified — only `downloadCount` is shown.
 */
export function FeatureCard({ item, onOpen, onInstall }: FeatureCardProps) {
  const isSelection = Boolean(item.appearanceThemeId || item.appearanceIconThemeId);
  const appearanceItem = item.type === 'theme' || item.type === 'iconTheme';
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
    <article style={cardStyle} aria-label={uiText('console.marketplace.highlight.095b29', { value0: item.title })}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, position: 'relative', flexWrap: 'wrap', minWidth: 0 }}>
        <Chip
          tone={item.type === 'agency' ? 'accent' : 'default'}
          leftIcon={<Icon name={kindIcon(item.type)} size="sm" />}
          style={{ fontSize: 10, minHeight: 20 }}
        >
          {kindLabel(item.type)}
        </Chip>
        <Chip style={{ fontSize: 10, minHeight: 20 }}>{uiText('components.highlight.c8ddc1')}</Chip>
      </div>
      <div style={{ position: 'relative', minWidth: 0 }}>
        <h3 style={{ fontSize: 15, fontWeight: 650, overflowWrap: 'anywhere', lineHeight: 1.3, margin: 0 }}>{item.title}</h3>
        <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 2 }}>
          {uiText('components.by.0e4434')} <b style={{ color: 'var(--lk-fg-2)', fontWeight: 500 }}>{seller}</b>
        </div>
      </div>
      <div
        style={{
          fontSize: 12.5,
          lineHeight: 1.5,
          color: 'var(--lk-fg-2)',
          position: 'relative',
          display: '-webkit-box',
          // biome-ignore lint/style/useNamingConvention: React CSS vendor-prefix property.
          WebkitLineClamp: 3,
          // biome-ignore lint/style/useNamingConvention: React CSS vendor-prefix property.
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
          overflowWrap: 'anywhere',
        }}
        title={item.description}
      >
        {item.description}
      </div>
      {item.type === 'agency' && (
        <div style={{ padding: '10px 12px', background: 'var(--lk-bg-2)', borderRadius: 8, border: '1px solid var(--lk-border)', position: 'relative' }}>
          <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', marginBottom: 4, fontWeight: 500 }}>{uiText('components.workflow.preview.8947dc')}</div>
          <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{uiText('console.open.the.preview.to.inspect.the.steps.declared.by.66b110')}</span>
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--lk-fg-2)', position: 'relative' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <Icon name="Download" size="sm" /> {item.downloadCount} {uiText('console.installs.0853da')}
        </span>
        <div style={{ flex: 1 }} />
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end', minWidth: 0 }}>
          {item.tags.slice(0, 3).map((t) => (
            <Chip key={`${item.id}-${t}`} style={{ fontSize: 10 }}>
              {t}
            </Chip>
          ))}
        </div>
      </div>
      <div style={actionRowStyle}>
        {item.active ? (
          <Chip tone="ok">{uiText('components.active.8263fd')}</Chip>
        ) : item.installed ? (
          <Chip tone="ok">{uiText('components.installed.256806')}</Chip>
        ) : null}
        <div style={{ flex: 1 }} />
        <Button size="sm" leftIcon={<Icon name="Eye" size="sm" />} onClick={() => onOpen?.(item)} aria-label={previewLabel}>
          Preview
        </Button>
        <Button
          variant="primary"
          size="sm"
          leftIcon={<Icon name="Download" size="sm" />}
          onClick={() => onInstall?.(item)}
          disabled={installDisabled}
          aria-label={installActionLabel}
        >
          {installLabel}
        </Button>
      </div>
    </article>
  );
}
