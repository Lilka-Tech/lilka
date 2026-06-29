import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Button } from '@/client/lilka/components/ui/button';
import type { DesktopSource } from '@/client/lilka/types/electron';
import { useDesktopSources } from '../hooks/useDesktopSources';

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 1100,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'rgba(0,0,0,0.45)',
  padding: 24,
};

const dialogStyle: CSSProperties = {
  width: 'min(720px, 100%)',
  maxHeight: '80vh',
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-md, 10px)',
  overflow: 'hidden',
  boxShadow: '0 20px 60px rgba(0,0,0,0.35)',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '12px 16px',
  borderBottom: '1px solid var(--lk-border)',
};

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
  gap: 12,
  padding: 16,
  overflow: 'auto',
};

const cardStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  padding: 8,
  borderRadius: 8,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  cursor: 'pointer',
  textAlign: 'left',
};

const thumbStyle: CSSProperties = {
  width: '100%',
  height: 100,
  objectFit: 'cover',
  borderRadius: 6,
  background: 'var(--lk-bg-3)',
};

const labelRowStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--lk-fg)' };
const messageStyle: CSSProperties = { padding: 24, textAlign: 'center', fontSize: 13, color: 'var(--lk-fg-3)' };

interface DesktopSourcePickerProps {
  onSelect: (source: DesktopSource) => void;
  onClose: () => void;
}

export function DesktopSourcePicker({ onSelect, onClose }: DesktopSourcePickerProps) {
  const { sources, loading, error, hasAccess, refresh } = useDesktopSources();
  const screens = sources.filter((s) => s.isScreen);
  const windows = sources.filter((s) => !s.isScreen);

  return (
    <div
      style={overlayStyle}
      role="dialog"
      aria-modal="true"
      onClick={(event) => event.target === event.currentTarget && onClose()}
      onKeyDown={(event) => event.key === 'Escape' && onClose()}
    >
      <div style={dialogStyle}>
        <div style={headerStyle}>
          <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--lk-fg)' }}>Escolha o que gravar</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="ghost" size="sm" onClick={() => void refresh()} disabled={loading}>
              <Icon name="Refresh" size="sm" /> Atualizar
            </Button>
            <Button variant="ghost" size="sm" onClick={onClose}>
              <Icon name="X" size="sm" />
            </Button>
          </div>
        </div>

        {!hasAccess ? (
          <div style={messageStyle}>
            O Lilka não tem permissão de Gravação de Tela. Conceda o acesso em Ajustes do Sistema › Privacidade e Segurança › Gravação de Tela, reabra o app e
            clique em Atualizar.
          </div>
        ) : error ? (
          <div style={messageStyle}>{error}</div>
        ) : loading ? (
          <div style={messageStyle}>Carregando fontes…</div>
        ) : sources.length === 0 ? (
          <div style={messageStyle}>Nenhuma tela ou janela disponível.</div>
        ) : (
          <div style={gridStyle}>
            {[...screens, ...windows].map((source) => (
              <button key={source.id} type="button" style={cardStyle} onClick={() => onSelect(source)}>
                {source.thumbnail ? <img src={source.thumbnail} style={thumbStyle} alt="" /> : <div style={thumbStyle} />}
                <span style={labelRowStyle}>
                  <Icon name={source.isScreen ? 'Film' : 'Box'} size="sm" />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{source.name}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
