import type { CSSProperties, ReactNode } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { AgencyPublicPreviewPanel } from './AgencyPublicPreviewPanel';
import styles from './MarketplaceEditorial.module.css';
import { marketplaceTypeIcon as kindIcon, marketplaceTypeLabel as kindLabel } from './marketplaceTypes';
import type { ListingSummary, MarketItem } from './types';

export interface MarketplaceDetailPanelProps {
  item: MarketItem;
  isInstalling: boolean;
  installError: string | null;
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

export function MarketplaceDetailPanel({ item, isInstalling, installError, onPreview }: MarketplaceDetailPanelProps) {
  const seller = item.sellerName?.trim() || 'Marketplace';

  return (
    <div className={styles.detail}>
      <section className={styles.hero} aria-label={`Detalhes de ${item.title}`}>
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
                Ativo
              </Chip>
            )}
            {!item.active && item.installed && (
              <Chip tone="ok" style={{ fontSize: 10 }}>
                Instalado
              </Chip>
            )}
          </div>
          <p className={styles.heroDescription}>{item.description}</p>
          <div className={styles.heroAuthor}>
            por <b style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>{seller}</b>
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
          Instalando pacote do marketplace…
        </InlineStatus>
      )}
      {!isInstalling && installError && (
        <InlineStatus tone="error" compact role="alert">
          {installError}
        </InlineStatus>
      )}

      <section className={styles.section}>
        <div className={styles.sectionLabel}>Detalhes do pacote</div>
        {item.marketplaceCatalogVersion && !item.detail && (
          <div style={{ marginTop: 8, fontSize: 12, color: 'var(--lk-fg-2)' }}>Versão: {item.marketplaceCatalogVersion}</div>
        )}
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

      {item.detail && (
        <section className={styles.section} aria-label="Metadados verificados do listing">
          <div className={styles.sectionLabel}>Listing publicado</div>
          <div style={{ display: 'grid', gap: 6, marginTop: 8, fontSize: 12, color: 'var(--lk-fg-3)' }}>
            <span>Versão: {item.detail.version}</span>
            <span>Licença: {item.detail.licenseCode}</span>
            <span title={item.detail.digest}>SHA-256: {item.detail.digest.slice(0, 16)}…</span>
            <span>Versões disponíveis: {item.detail.availableVersions.join(', ') || item.detail.version}</span>
            <span>Permissões declaradas: {Object.keys(item.detail.permissions).length ? Object.keys(item.detail.permissions).join(', ') : 'nenhuma'}</span>
          </div>
        </section>
      )}

      {/* Flow preview for agencies */}
      {item.type === 'agency' && (
        <section style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 12, background: 'var(--lk-bg)' }}>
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
                ? 'Prévia de cores disponível sem aplicar o tema.'
                : 'Prévia visual indisponível: cores não disponíveis localmente.'
              : 'Ícones aplicados ao explorer do Code.'}
          </span>
        </section>
      )}

      {/* Metrics */}
      <div className={styles.metricStrip}>
        <Metric label="Instalações" value={item.downloadCount} detail="total" />
        <Metric label="Comentários" value={0} detail="nenhum publicado" />
        <Metric label="Fonte" value={item.sourceLabel ?? kindLabel(item.type)} detail={kindLabel(item.type)} />
      </div>

      {/* Protected note */}
      <div className={styles.protectedNote}>
        <Icon name="Lock" size="sm" />
        <span>O preview público não expõe prompts, steps, comandos, skills internas nem o pacote exportado.</span>
      </div>

      {/* Comments */}
      <section className={styles.section}>
        <div className={styles.sectionLabel}>Comentários públicos</div>
        <div className={styles.emptyComment}>Nenhum comentário público registrado para este listing.</div>
      </section>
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
