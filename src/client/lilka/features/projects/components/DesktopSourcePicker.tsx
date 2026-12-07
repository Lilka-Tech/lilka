import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { t as uiText } from '@/client/lilka/i18n';
import type { DesktopSource } from '@/client/lilka/types/electron';
import { useDesktopSources } from '../hooks/useDesktopSources';

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
  gap: 12,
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

const selectedCardStyle: CSSProperties = {
  ...cardStyle,
  border: '1px solid color-mix(in oklab, var(--lk-accent) 55%, var(--lk-border))',
  background: 'color-mix(in oklab, var(--lk-accent-soft) 70%, var(--lk-bg-2))',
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
const footerInfoStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, marginRight: 'auto', fontSize: 12, color: 'var(--lk-fg-3)' };

interface DesktopSourcePickerProps {
  selectedSourceIds: ReadonlySet<string>;
  onToggle: (source: DesktopSource) => void;
  onClose: () => void;
}

export function DesktopSourcePicker({ selectedSourceIds, onToggle, onClose }: DesktopSourcePickerProps) {
  const { sources, loading, error, hasAccess, refresh } = useDesktopSources();
  const screens = sources.filter((s) => s.isScreen);
  const windows = sources.filter((s) => !s.isScreen);
  const selectedCount = selectedSourceIds.size;

  return (
    <Dialog
      open
      onClose={onClose}
      width={720}
      title={uiText('components.choose.what.to.record.d435a9')}
      description={uiText('projects.select.one.or.more.screens.windows.389253')}
      footer={
        <>
          <span style={footerInfoStyle}>
            {selectedCount === 0 ? uiText('projects.no.source.selected.10664f') : uiText('projects.source.selected.8e504a', { count: selectedCount })}
            <Button variant="ghost" size="sm" onClick={() => void refresh()} disabled={loading}>
              <Icon name="Refresh" size="sm" /> {uiText('console.refresh.7ed81f')}
            </Button>
          </span>
          <Button variant="default" size="sm" onClick={onClose}>
            {uiText('components.finish.13e7b0')}
          </Button>
        </>
      }
    >
      {!hasAccess ? (
        <div style={messageStyle}>{uiText('projects.lilka.does.not.have.screen.recording.permission.grant.access.0172ad')}</div>
      ) : error ? (
        <div style={messageStyle}>{error}</div>
      ) : loading ? (
        <div style={messageStyle}>{uiText('projects.loading.sources.cbfd06')}</div>
      ) : sources.length === 0 ? (
        <div style={messageStyle}>{uiText('projects.no.screens.or.windows.available.023769')}</div>
      ) : (
        <div style={gridStyle}>
          {[...screens, ...windows].map((source) => {
            const selected = selectedSourceIds.has(source.id);
            return (
              <button key={source.id} type="button" style={selected ? selectedCardStyle : cardStyle} aria-pressed={selected} onClick={() => onToggle(source)}>
                {source.thumbnail ? <img src={source.thumbnail} style={thumbStyle} alt="" /> : <div style={thumbStyle} />}
                <span style={labelRowStyle}>
                  <Icon name={selected ? 'Check' : source.isScreen ? 'Film' : 'Box'} size="sm" />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{source.name}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </Dialog>
  );
}
