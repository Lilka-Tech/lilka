import type { CSSProperties, ReactNode } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { MiniFlowPreview } from '@/client/lilka/components/molecules/MiniFlowPreview';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import styles from './MarketplaceEditorial.module.css';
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
