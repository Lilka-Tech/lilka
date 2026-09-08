import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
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
      ? 'O ai-memory mantém o contexto operacional deste projeto; o MemPalace preserva evidência investigativa detalhada em um store físico separado.'
      : 'Cada usuário tem stores privados e separados: ai-memory para operação diária e MemPalace para recuperação profunda.';

  return (
    <div style={memoryCardStyle}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <Icon name="DB" size="sm" style={{ color: 'var(--lk-accent)', marginTop: 2, flexShrink: 0 }} />
        <div style={{ minWidth: 0 }}>
          <div style={memorySectionTitleStyle}>Como funcionam as duas memórias</div>
          <p style={{ fontSize: 12.5, color: 'var(--lk-fg-3)', margin: '6px 0 0', lineHeight: 1.5 }}>{focusLine}</p>
        </div>
      </div>

      {!compact && (
        <div style={gridStyle}>
          <div style={layerStyle}>
            <div style={memoryLabelStyle}>ai-memory · operacional</div>
            <div style={{ fontSize: 12.5, color: 'var(--lk-fg-2)', marginTop: 6, lineHeight: 1.45 }}>
              Briefing e busca relevante entram como contexto tipado nas execuções internas e ACP. Não há MemoryProfile paralelo.
            </div>
          </div>
          <div style={layerStyle}>
            <div style={memoryLabelStyle}>MemPalace · investigativa</div>
            <div style={{ fontSize: 12.5, color: 'var(--lk-fg-2)', marginTop: 6, lineHeight: 1.45 }}>{memoryGranularExplainerHint}</div>
          </div>
        </div>
      )}

      {!compact && (
        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-4)', marginTop: 10, lineHeight: 1.45 }}>
          USER e PROJECT permanecem fisicamente separados; apenas triggers explícitos podem iniciar a curadoria.
        </div>
      )}
    </div>
  );
}
