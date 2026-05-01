import type { CSSProperties, ReactNode } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { MiniFlowPreview } from '@/client/lilka/components/molecules/MiniFlowPreview';
import type { ListingSummary } from '@/server/lilka/marketplace-proxy/domain/dtos/marketplace.dto';

type MarketplacePreviewItem = ListingSummary & {
  sourceLabel?: string;
  installed?: boolean;
  installable?: boolean;
  active?: boolean;
  appearanceThemeId?: string;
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

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.45)',
  display: 'grid',
  placeItems: 'center',
  padding: 16,
  overflow: 'auto',
  zIndex: 70,
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

const modalStyle: CSSProperties = {
  width: 720,
  maxWidth: '94vw',
  maxHeight: 'calc(100dvh - 32px)',
  minHeight: 0,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  boxShadow: 'var(--lk-sh-pop)',
  display: 'flex',
  flexDirection: 'column',
  position: 'relative',
  zIndex: 1,
  overflow: 'hidden',
};

const labelStyle: CSSProperties = {
  fontSize: 10.5,
  color: 'var(--lk-fg-4)',
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  fontWeight: 600,
};

const metricGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))',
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
};

const modalBodyStyle: CSSProperties = {
  flex: '1 1 auto',
  minHeight: 0,
  padding: 16,
  overflowY: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
};

export function MarketplacePreviewDialog({ item, isInstalling = false, installError, onClose, onInstall }: MarketplacePreviewDialogProps) {
  const isAppearanceSelection = Boolean(item.appearanceThemeId || item.appearanceIconThemeId);
  const actionLabel = item.active
    ? 'Ativo'
    : isAppearanceSelection
      ? 'Aplicar'
      : item.installed
        ? 'Instalado'
        : item.type === 'theme' || item.type === 'iconTheme'
          ? 'Instalar e aplicar'
          : 'Instalar';
  const installDisabled = isInstalling || item.active === true || (!isAppearanceSelection && item.installed === true) || item.installable === false;

  return (
    <div style={backdropStyle}>
      <button type="button" aria-label="Fechar preview do marketplace" onClick={onClose} disabled={isInstalling} style={backdropButtonStyle} />
      <div style={modalStyle} role="dialog" aria-modal="true" aria-label={`Preview de ${item.title}`}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-border)' }}>
          <Icon
            name={
              item.type === 'agency'
                ? 'Agency'
                : item.type === 'agent'
                  ? 'Agents'
                  : item.type === 'theme'
                    ? 'Settings'
                    : item.type === 'iconTheme'
                      ? 'File'
                      : 'Sparkles'
            }
            size="sm"
          />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.title}</div>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 1 }}>por {item.sellerName}</div>
          </div>
          <Chip tone={item.type === 'agency' ? 'accent' : 'default'} style={{ fontSize: 10, height: 18 }}>
            {kindLabel(item.type)}
          </Chip>
          {item.sourceLabel && <Chip style={{ fontSize: 10, height: 18 }}>{item.sourceLabel}</Chip>}
          <Button size="sm" leftIcon={<Icon name="X" size="sm" />} onClick={onClose} disabled={isInstalling}>
            Fechar
          </Button>
        </div>

        <div style={modalBodyStyle}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: item.type === 'agency' ? 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))' : '1fr',
              gap: 14,
              alignItems: 'stretch',
            }}
          >
            <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={labelStyle}>Descrição pública</div>
              <div style={{ fontSize: 13, color: 'var(--lk-fg-2)', lineHeight: 1.55 }}>{item.description}</div>
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 4 }}>
                {item.tags.map((tag) => (
                  <Chip key={tag} style={{ fontSize: 10 }}>
                    {tag}
                  </Chip>
                ))}
              </div>
            </section>

            {item.type === 'agency' && (
              <section style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 10, background: 'var(--lk-bg-2)' }}>
                <div style={{ ...labelStyle, marginBottom: 8 }}>Fluxo público</div>
                <MiniFlowPreview agentsCount={4} />
              </section>
            )}
          </div>

          <div style={metricGridStyle}>
            <Metric label="Uso" value={item.downloadCount} detail="instalações" />
            <Metric label="Comentários" value={0} detail="públicos" />
            <Metric label="Fonte" value={item.sourceLabel ?? kindLabel(item.type)} detail={kindLabel(item.type)} />
          </div>

          <div style={protectedStyle}>
            <Icon name="Lock" size="sm" />
            <span>Prompts, steps, comandos, skills internas e pacote exportado ficam fechados no preview público.</span>
          </div>

          <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={labelStyle}>Comentários públicos</div>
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
              Ainda não há comentários públicos para este listing.
            </div>
          </section>

          {installError && (
            <div
              style={{
                color: 'var(--lk-err)',
                background: 'var(--lk-err-soft)',
                border: '1px solid color-mix(in oklab, var(--lk-err) 35%, transparent)',
                borderRadius: 8,
                padding: 10,
                fontSize: 12,
              }}
            >
              {installError}
            </div>
          )}
          {!installError && item.installable === false && item.installUnavailableReason && (
            <div
              style={{
                color: 'var(--lk-err)',
                background: 'var(--lk-err-soft)',
                border: '1px solid color-mix(in oklab, var(--lk-err) 35%, transparent)',
                borderRadius: 8,
                padding: 10,
                fontSize: 12,
              }}
            >
              {item.installUnavailableReason}
            </div>
          )}
        </div>

        <div style={{ padding: 12, borderTop: '1px solid var(--lk-border)', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 12, fontWeight: 600 }}>{item.sourceLabel ?? kindLabel(item.type)}</div>
          <div style={{ flex: 1 }} />
          <Button size="sm" onClick={onClose} disabled={isInstalling}>
            Cancelar
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Download" size="sm" />} onClick={() => onInstall(item)} disabled={installDisabled}>
            {isInstalling ? 'Instalando…' : actionLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Metric({ label, value, detail }: { label: string; value: ReactNode; detail: string }) {
  return (
    <div style={metricStyle}>
      <div style={labelStyle}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 650, marginTop: 5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</div>
      <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 1 }}>{detail}</div>
    </div>
  );
}

function kindLabel(kind: ListingSummary['type']): string {
  if (kind === 'agency') return 'agência';
  if (kind === 'agent') return 'agente';
  if (kind === 'skill') return 'skill';
  if (kind === 'theme') return 'tema';
  return 'ícones';
}
