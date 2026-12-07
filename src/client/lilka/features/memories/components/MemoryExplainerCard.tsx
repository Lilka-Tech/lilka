import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { memoryCardStyle, memoryLabelStyle, memorySectionTitleStyle } from '../memoryUiShared';
import { Inline } from '@/client/lilka/components/ui/layout';

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: 10,
  marginTop: 12,
};

const layerStyle: CSSProperties = {
  padding: '10px 12px',
  borderRadius: 8,
  border: '1px solid var(--lk-divider)',
  background: 'var(--lk-bg-2)',
};

type MemoryExplainerCardProps = {
  compact?: boolean;
  focus?: 'global' | 'project';
};

export function MemoryExplainerCard({ compact = false, focus = 'global' }: MemoryExplainerCardProps) {
  const focusLine = focus === 'project' ? uiText('memory.native.explainProject') : uiText('memory.native.explainUser');

  return (
    <div style={memoryCardStyle}>
      <Inline gap={10} align="start">
        <Icon name="DB" size="sm" style={{ color: 'var(--lk-accent)', marginTop: 2, flexShrink: 0 }} />
        <div style={{ minWidth: 0 }}>
          <div style={memorySectionTitleStyle}>{uiText('memory.native.how')}</div>
          <p style={{ fontSize: 12.5, color: 'var(--lk-fg-3)', margin: '6px 0 0', lineHeight: 1.5 }}>{focusLine}</p>
        </div>
      </Inline>

      {!compact && (
        <div style={gridStyle}>
          <div style={layerStyle}>
            <div style={memoryLabelStyle}>{uiText('memory.native.how')}</div>
            <div style={{ fontSize: 12.5, color: 'var(--lk-fg-2)', marginTop: 6, lineHeight: 1.45 }}>{uiText('memory.native.hooks')}</div>
          </div>
        </div>
      )}

      {!compact && <div style={{ fontSize: 11.5, color: 'var(--lk-fg-4)', marginTop: 10, lineHeight: 1.45 }}>{uiText('memory.native.hooks')}</div>}
    </div>
  );
}
