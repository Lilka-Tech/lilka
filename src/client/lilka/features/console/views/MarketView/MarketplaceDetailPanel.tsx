import type { CSSProperties, ReactNode } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { MiniFlowPreview } from '@/client/lilka/components/molecules/MiniFlowPreview';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import type { ListingSummary, MarketItem } from './types';

export interface MarketplaceDetailPanelProps {
  item: MarketItem;
  isInstalling: boolean;
  installError: string | null;
  onInstall: (item: MarketItem) => void;
  onPreview: (item: MarketItem) => void;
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
  background: 'var(--lk-bg)',
};

const protectedStyle: CSSProperties = {
  border: '1px dashed var(--lk-border-strong)',
  borderRadius: 8,
  padding: 12,
  background: 'var(--lk-bg)',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  color: 'var(--lk-fg-3)',
  fontSize: 12,
  lineHeight: 1.45,
  minWidth: 0,
  overflowWrap: 'anywhere',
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

export function MarketplaceDetailPanel({ item, isInstalling, installError, onInstall, onPreview }: MarketplaceDetailPanelProps) {
  const isAppearanceSelection = Boolean(item.appearanceThemeId || item.appearanceIconThemeId);
  const appearanceItem = item.type === 'theme' || item.type === 'iconTheme';
  const installDisabled =
    isInstalling || item.active === true || (!isAppearanceSelection && item.installed === true && !appearanceItem) || item.installable === false;
  const installLabel = item.active
    ? 'Ativo'
    : isAppearanceSelection || (appearanceItem && item.installed)
      ? 'Aplicar'
      : item.installed
        ? 'Instalado'
        : 'Instalar';

  const seller = item.sellerName?.trim() || 'Marketplace';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header info */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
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
                Ativo
              </Chip>
            )}
            {!item.active && item.installed && (
              <Chip tone="ok" style={{ fontSize: 10 }}>
                Instalado
              </Chip>
            )}
          </div>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>
            por <b style={{ color: 'var(--lk-fg-2)', fontWeight: 500 }}>{seller}</b>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
          <Button size="sm" leftIcon={<Icon name="Eye" size="sm" />} onClick={() => onPreview(item)}>
            Preview
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Icon name="Download" size="sm" />}
            onClick={() => onInstall(item)}
            disabled={installDisabled}
            title={item.installUnavailableReason}
          >
            {isInstalling ? 'Instalando…' : installLabel}
          </Button>
        </div>
      </div>

      {/* Status messages */}
      {isInstalling && (
        <InlineStatus icon="Download" compact>
          Instalando pacote do marketplace…
        </InlineStatus>
      )}
      {!isInstalling && installError && (
        <InlineStatus tone="error" compact role="alert">
          {installError}
        </InlineStatus>
      )}

      {/* Description */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={labelStyle}>Descrição</div>
        <div style={{ fontSize: 13, color: 'var(--lk-fg-2)', lineHeight: 1.55, overflowWrap: 'anywhere' }}>{item.description}</div>
        {item.tags.length > 0 && (
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 4, minWidth: 0 }}>
            {item.tags.map((tag) => (
              <Chip key={tag} style={{ fontSize: 10, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }} title={tag}>
                {tag}
              </Chip>
            ))}
          </div>
        )}
      </section>

      {/* Flow preview for agencies */}
      {item.type === 'agency' && (
        <section style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 12, background: 'var(--lk-bg)' }}>
          <div style={{ ...labelStyle, marginBottom: 8 }}>Fluxo público</div>
          <MiniFlowPreview agentsCount={4} />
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
            {item.type === 'theme' ? 'Preview visual disponível após instalação.' : 'Ícones aplicados ao explorer do Code.'}
          </span>
        </section>
      )}

      {/* Metrics */}
      <div style={metricGridStyle}>
        <Metric label="Instalações" value={item.downloadCount} detail="total" />
        <Metric label="Comentários" value={0} detail="nenhum publicado" />
        <Metric label="Fonte" value={item.sourceLabel ?? kindLabel(item.type)} detail={kindLabel(item.type)} />
      </div>

      {/* Protected note */}
      <div style={protectedStyle}>
        <Icon name="Lock" size="sm" />
        <span>O preview público não expõe prompts, steps, comandos, skills internas nem o pacote exportado.</span>
      </div>

      {/* Comments */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={labelStyle}>Comentários públicos</div>
        <div
          style={{
            border: '1px solid var(--lk-border)',
            borderRadius: 8,
            padding: 12,
            color: 'var(--lk-fg-3)',
            fontSize: 12,
            background: 'var(--lk-bg)',
          }}
        >
          Nenhum comentário público registrado para este listing.
        </div>
      </section>
    </div>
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
