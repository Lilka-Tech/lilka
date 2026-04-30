import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { MarketplaceAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';
import { formatCategory, formatSourceInfo } from './appearance-marketplace.utils';

const mutedStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
};

const cardStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  minHeight: 190,
  padding: 12,
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
  background: 'var(--lk-panel)',
};

const chipStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: 22,
  padding: '0 8px',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-xs)',
  color: 'var(--lk-fg-2)',
  fontSize: 11,
  lineHeight: 1,
  whiteSpace: 'nowrap',
};

export interface AppearanceMarketplaceCardProps {
  extension: MarketplaceAppearanceExtension;
  isInstalling: boolean;
  onInstall: () => void;
}

export function AppearanceMarketplaceCard({ extension, isInstalling, onInstall }: AppearanceMarketplaceCardProps) {
  const categories = extension.categories.map((category) => formatCategory(category)).join(', ');
  const sourceInfo = formatSourceInfo(extension.source);
  const iconName = extension.categories.includes('icon-theme') || extension.categories.includes('product-icon-theme') ? 'Folder' : 'Settings';

  return (
    <article
      style={{
        ...cardStyle,
        opacity: extension.compatible ? 1 : 0.65,
        borderColor: extension.installed ? 'var(--lk-accent)' : 'var(--lk-border)',
      }}
      aria-label={`${extension.displayName} — ${categories}`}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 650, overflowWrap: 'anywhere' }}>{extension.displayName}</div>
          <div style={mutedStyle}>
            {extension.publisher ? `${extension.publisher} · ` : ''}
            {extension.version && extension.version !== '0.0.0' ? `v${extension.version}` : ''}
          </div>
        </div>
        <Icon name={iconName} size="sm" />
      </div>

      <p style={{ ...mutedStyle, margin: 0, minHeight: 34, overflowWrap: 'anywhere' }}>
        {extension.description ?? 'Extensão visual preparada para Appearance.'}
      </p>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 'auto' }}>
        <span style={chipStyle}>{categories}</span>
        <span style={{ ...chipStyle, background: sourceInfo.bg, color: sourceInfo.fg, borderColor: sourceInfo.border }}>{sourceInfo.label}</span>
        <span style={{ ...chipStyle, color: extension.compatible ? 'var(--lk-ok)' : 'var(--lk-err)' }}>
          {extension.compatible ? 'Compatible' : 'Incompatible'}
        </span>
        {extension.installed ? <span style={{ ...chipStyle, color: 'var(--lk-accent)', borderColor: 'var(--lk-accent)' }}>Installed</span> : null}
      </div>

      <MarketplaceAction extension={extension} isInstalling={isInstalling} onInstall={onInstall} />
    </article>
  );
}

function MarketplaceAction({
  extension,
  isInstalling,
  onInstall,
}: {
  extension: MarketplaceAppearanceExtension;
  isInstalling: boolean;
  onInstall: () => void;
}) {
  if (extension.installed) {
    return (
      <Button size="sm" variant="default" disabled>
        Instalado
      </Button>
    );
  }

  if (!extension.compatible) {
    return (
      <Button size="sm" variant="default" disabled>
        Incompatível
      </Button>
    );
  }

  if (extension.installable) {
    return (
      <Button size="sm" variant="primary" disabled={isInstalling} onClick={onInstall}>
        Instalar
      </Button>
    );
  }

  return (
    <Button size="sm" variant="default" disabled title={extension.installUnavailableReason}>
      {extension.installUnavailableReason ?? 'Coming soon'}
    </Button>
  );
}
