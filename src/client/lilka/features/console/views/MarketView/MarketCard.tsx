import type { CSSProperties } from 'react';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { MiniFlowPreview } from '@/client/lilka/components/molecules/MiniFlowPreview';
import type { ListingSummary } from '@/server/lilka/marketplace-proxy/domain/dtos/marketplace.dto';

type MarketCardItem = ListingSummary & {
  sourceLabel?: string;
  installed?: boolean;
  active?: boolean;
  installUnavailableReason?: string;
};

export interface MarketCardProps {
  item: MarketCardItem;
  compact?: boolean;
  onOpen?: (item: MarketCardItem) => void;
}

const cardStyle: CSSProperties = {
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  padding: 14,
  boxShadow: 'var(--lk-sh-1)',
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  cursor: 'pointer',
  transition: 'box-shadow .15s, transform .12s',
  textAlign: 'left',
  width: '100%',
  color: 'inherit',
};

function kindLabel(kind: ListingSummary['type']): string {
  if (kind === 'agency') return 'agência';
  if (kind === 'agent') return 'agente';
  if (kind === 'skill') return 'skill';
  if (kind === 'theme') return 'tema';
  return 'ícones';
}

function kindIcon(kind: ListingSummary['type']): 'Agency' | 'Agents' | 'Sparkles' | 'Settings' | 'File' {
  if (kind === 'agency') return 'Agency';
  if (kind === 'agent') return 'Agents';
  if (kind === 'skill') return 'Sparkles';
  if (kind === 'theme') return 'Settings';
  return 'File';
}

/**
 * MarketCard — compact card rendering a single `ListingSummary`.
 * Mirrors mock `MarketCard` (marketplace.jsx:181-225). Rating / reviews /
 * verified / agents mock fields are *not* on the server schema —
 * we derive what we can (downloadCount → installs) and omit the rest.
 */
export function MarketCard({ item, compact, onOpen }: MarketCardProps) {
  return (
    <button type="button" style={cardStyle} onClick={() => onOpen?.(item)}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <Chip
          tone={item.type === 'agency' ? 'accent' : 'default'}
          leftIcon={<Icon name={kindIcon(item.type)} size="sm" />}
          style={{ fontSize: 10, height: 18 }}
        >
          {kindLabel(item.type)}
        </Chip>
        <div style={{ flex: 1 }} />
        {item.sourceLabel && <Chip style={{ fontSize: 10 }}>{item.sourceLabel}</Chip>}
      </div>
      <div>
        <div style={{ fontSize: 14, fontWeight: 600, letterSpacing: -0.1 }}>{item.title}</div>
        <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 1 }}>por {item.sellerName}</div>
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
        }}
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
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11, color: 'var(--lk-fg-2)', marginTop: 'auto' }}>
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
          {item.tags.slice(0, 2).map((t) => (
            <Chip key={t} style={{ fontSize: 10 }}>
              {t}
            </Chip>
          ))}
        </div>
      </div>
    </button>
  );
}
