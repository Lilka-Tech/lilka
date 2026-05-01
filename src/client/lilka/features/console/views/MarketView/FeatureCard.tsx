import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { MiniFlowPreview } from '@/client/lilka/components/molecules/MiniFlowPreview';
import type { ListingSummary } from '@/server/lilka/marketplace-proxy/domain/dtos/marketplace.dto';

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
  padding: 18,
  boxShadow: 'var(--lk-sh-2)',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  position: 'relative',
  overflow: 'hidden',
};

const glowStyle: CSSProperties = {
  position: 'absolute',
  top: -60,
  right: -60,
  width: 180,
  height: 180,
  background: 'radial-gradient(circle, var(--lk-accent-soft), transparent 60%)',
  borderRadius: '50%',
  pointerEvents: 'none',
};

const actionRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
  marginTop: 4,
  position: 'relative',
};

/**
 * FeatureCard — large hero-style marketplace card for the weekly highlight row.
 * Mirrors mock `FeatureCard` (marketplace.jsx:131-179). Server schema lacks
 * rating / reviews / verified — only `downloadCount` is shown.
 */
export function FeatureCard({ item, onOpen, onInstall }: FeatureCardProps) {
  const kindIcon =
    item.type === 'agency' ? 'Agency' : item.type === 'agent' ? 'Agents' : item.type === 'theme' ? 'Settings' : item.type === 'iconTheme' ? 'File' : 'Sparkles';
  const kindLabel =
    item.type === 'agency' ? 'agência' : item.type === 'agent' ? 'agente' : item.type === 'theme' ? 'tema' : item.type === 'iconTheme' ? 'ícones' : 'skill';
  const isSelection = Boolean(item.appearanceThemeId || item.appearanceIconThemeId);
  const installDisabled = item.active === true || (!isSelection && item.installed === true) || item.installable === false;
  const installLabel = item.active ? 'Ativo' : isSelection ? 'Aplicar' : item.installed ? 'Instalado' : 'Instalar';

  return (
    <div style={cardStyle}>
      <div style={glowStyle} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, position: 'relative' }}>
        <Chip tone={item.type === 'agency' ? 'accent' : 'default'} leftIcon={<Icon name={kindIcon} size="sm" />} style={{ fontSize: 10, height: 18 }}>
          {kindLabel}
        </Chip>
        <Chip style={{ background: '#000', color: '#fff', fontSize: 10, border: 'none' }}>★ featured</Chip>
      </div>
      <div style={{ position: 'relative' }}>
        <div style={{ fontSize: 18, fontWeight: 600, letterSpacing: -0.2 }}>{item.title}</div>
        <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 2 }}>
          por <b style={{ color: 'var(--lk-fg-2)', fontWeight: 500 }}>{item.sellerName}</b>
        </div>
      </div>
      <div style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--lk-fg-2)', position: 'relative' }}>{item.description}</div>
      {item.type === 'agency' && (
        <div style={{ padding: '10px 12px', background: 'var(--lk-bg-2)', borderRadius: 8, border: '1px solid var(--lk-border)', position: 'relative' }}>
          <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', marginBottom: 4, fontWeight: 500 }}>Preview do fluxo</div>
          <MiniFlowPreview agentsCount={4} />
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--lk-fg-2)', position: 'relative' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <Icon name="Download" size="sm" /> {item.downloadCount} instalações
        </span>
        <div style={{ flex: 1 }} />
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {item.tags.slice(0, 3).map((t) => (
            <Chip key={t} style={{ fontSize: 10 }}>
              {t}
            </Chip>
          ))}
        </div>
      </div>
      <div style={actionRowStyle}>
        {item.active ? <Chip tone="ok">Ativo</Chip> : item.installed ? <Chip tone="ok">Instalado</Chip> : null}
        <div style={{ flex: 1 }} />
        <Button size="sm" leftIcon={<Icon name="Eye" size="sm" />} onClick={() => onOpen?.(item)}>
          Preview
        </Button>
        <Button variant="primary" size="sm" leftIcon={<Icon name="Download" size="sm" />} onClick={() => onInstall?.(item)} disabled={installDisabled}>
          {installLabel}
        </Button>
      </div>
    </div>
  );
}
