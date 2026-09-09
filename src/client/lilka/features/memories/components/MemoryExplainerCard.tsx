import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { memoryCardStyle, memoryGranularExplainerHint, memoryLabelStyle, memorySectionTitleStyle } from '../memoryUiShared';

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
  const focusLine =
    focus === 'project'
      ? uiText('memories.ai.memory.maintains.this.project.s.operational.context.mempalace.a73f2d')
      : uiText('memories.each.user.has.separate.private.stores.ai.memory.for.106d6b');

  return (
    <div style={memoryCardStyle}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <Icon name="DB" size="sm" style={{ color: 'var(--lk-accent)', marginTop: 2, flexShrink: 0 }} />
        <div style={{ minWidth: 0 }}>
          <div style={memorySectionTitleStyle}>{uiText('memories.how.the.two.memory.stores.work.dc301a')}</div>
          <p style={{ fontSize: 12.5, color: 'var(--lk-fg-3)', margin: '6px 0 0', lineHeight: 1.5 }}>{focusLine}</p>
        </div>
      </div>

      {!compact && (
        <div style={gridStyle}>
          <div style={layerStyle}>
            <div style={memoryLabelStyle}>{uiText('components.ai.memory.operational.405dae')}</div>
            <div style={{ fontSize: 12.5, color: 'var(--lk-fg-2)', marginTop: 6, lineHeight: 1.45 }}>
              {uiText('memories.briefings.and.relevant.retrieval.enter.internal.and.acp.executions.fe7b86')}
            </div>
          </div>
          <div style={layerStyle}>
            <div style={memoryLabelStyle}>{uiText('components.mempalace.investigative.82eaaf')}</div>
            <div style={{ fontSize: 12.5, color: 'var(--lk-fg-2)', marginTop: 6, lineHeight: 1.45 }}>{memoryGranularExplainerHint}</div>
          </div>
        </div>
      )}

      {!compact && (
        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-4)', marginTop: 10, lineHeight: 1.45 }}>
          {uiText('memories.user.and.project.remain.physically.separate.only.explicit.triggers.7c131f')}
        </div>
      )}
    </div>
  );
}
