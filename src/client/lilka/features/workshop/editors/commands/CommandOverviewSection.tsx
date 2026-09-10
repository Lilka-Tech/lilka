import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';

const rootStyle: CSSProperties = {
  padding: 24,
  display: 'flex',
  flexDirection: 'column',
  gap: 20,
  maxWidth: 900,
  margin: '0 auto',
  width: '100%',
  boxSizing: 'border-box',
};

const cardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  overflow: 'hidden',
};

const cardHeaderStyle: CSSProperties = {
  padding: '16px 16px 0',
  fontSize: 13,
  fontWeight: 700,
  color: 'var(--lk-fg-2)',
};

const cardBodyStyle: CSSProperties = {
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
};

const quickLinksStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
  gap: 8,
};

const quickLinkStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '10px 12px',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg)',
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12,
  fontWeight: 500,
  color: 'var(--lk-fg-2)',
  textAlign: 'left',
  width: '100%',
};

type CommandData = { id: string; name: string; description?: string | null; inputTemplate?: string | null };

interface CommandOverviewSectionProps {
  command: CommandData;
  onNavigate: (section: string) => void;
}

export function CommandOverviewSection({ command, onNavigate }: CommandOverviewSectionProps) {
  return (
    <div style={rootStyle}>
      {/* Info card */}
      <div style={cardStyle}>
        <div style={cardHeaderStyle}>{uiText('console.summary.ef8d51')}</div>
        <div style={cardBodyStyle}>
          {command.description && <p style={{ fontSize: 12, color: 'var(--lk-fg-3)', margin: 0, lineHeight: 1.5 }}>{command.description}</p>}
          {command.inputTemplate && (
            <div>
              <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', fontWeight: 600 }}>Input template:</span>
              <pre
                style={{
                  fontSize: 11,
                  color: 'var(--lk-fg-3)',
                  margin: '4px 0 0',
                  background: 'var(--lk-bg-2)',
                  padding: 8,
                  borderRadius: 6,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {command.inputTemplate}
              </pre>
            </div>
          )}
        </div>
      </div>

      {/* Quick links */}
      <div style={cardStyle}>
        <div style={cardHeaderStyle}>{uiText('workshop.shortcuts.c7f81c')}</div>
        <div style={cardBodyStyle}>
          <div style={quickLinksStyle}>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('implementation')}>
              <Icon name="Code" size="sm" /> {uiText('workshop.edit.implementation.f433be')}
            </button>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('trigger')}>
              <Icon name="Zap" size="sm" /> {uiText('components.configure.trigger.70e65a')}
            </button>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('parameters')}>
              <Icon name="Settings" size="sm" /> {uiText('workshop.view.parameters.80d13f')}
            </button>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('history')}>
              <Icon name="Clock" size="sm" /> {uiText('workshop.view.history.07a6c2')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
