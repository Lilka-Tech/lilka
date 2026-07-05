import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { MiniFlowPreview } from '@/client/lilka/components/molecules/MiniFlowPreview';
import type { ListingSummary } from './types';

type MarketCardItem = ListingSummary & {
  sourceLabel?: string;
  installed?: boolean;
  installable?: boolean;
  active?: boolean;
  appearanceThemeId?: string;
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

function kindLabel(kind: ListingSummary['type']): string {
  if (kind === 'agency') return 'agência';
  if (kind === 'agent') return 'agente';
  if (kind === 'skill') return 'skill';
  if (kind === 'theme') return 'tema';
  return 'ícones';
}

function kindIcon(kind: ListingSummary['type']): IconName {
  if (kind === 'agency') return 'Agency';
  if (kind === 'agent') return 'Agents';
  if (kind === 'skill') return 'Sparkles';
  if (kind === 'theme') return 'Settings';
  return 'File';
}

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
  const installDisabled =
    item.active === true || (!isSelection && item.installed === true && !appearanceItem) || item.installable === false;
  const installLabel = item.active
    ? 'Ativo'
    : isSelection || (appearanceItem && item.installed)
      ? 'Aplicar'
      : item.installed
        ? 'Instalado'
        : 'Instalar';
  const seller = sellerLabel(item.sellerName);
  const previewLabel = `Abrir preview de ${item.title}`;
  const installActionLabel = `${installLabel} ${item.title}`;

  return (
    <article style={cardStyle} aria-label={`Item do marketplace: ${item.title}`}>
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
        <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 1 }}>por {seller}</div>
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
        <div style={{ padding: '8px 10px', background: 'var(--lk-bg-2)', borderRadius: 6, border: '1px solid var(--lk-border)' }}>
          <MiniFlowPreview agentsCount={4} />
        </div>
      )}
      {!compact && (item.type === 'theme' || item.type === 'iconTheme') && (
        <div style={{ padding: '8px 10px', background: 'var(--lk-bg-2)', borderRadius: 6, border: '1px solid var(--lk-border)', display: 'flex', gap: 6 }}>
          <Icon name={kindIcon(item.type)} size="sm" style={{ color: 'var(--lk-accent)' }} />
          <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>
            {item.type === 'theme' ? 'Preview visual disponível após instalação.' : 'Ícones aplicados ao explorer do Code.'}
          </span>
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11, color: 'var(--lk-fg-2)' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 3, color: 'var(--lk-fg-3)' }}>
          <Icon name="Download" size="sm" /> {item.downloadCount}
        </span>
        <div style={{ flex: 1 }} />
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end', minWidth: 0 }}>
          {item.active && (
            <Chip tone="ok" style={{ fontSize: 10 }}>
              Ativo
            </Chip>
          )}
          {!item.active && item.installed && (
            <Chip tone="ok" style={{ fontSize: 10 }}>
              Instalado
            </Chip>
          )}
          {item.tags.slice(0, compact ? 1 : 2).map((t) => (
            <Chip key={`${item.id}-${t}`} style={{ fontSize: 10 }}>
              {t}
            </Chip>
          ))}
        </div>
      </div>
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
