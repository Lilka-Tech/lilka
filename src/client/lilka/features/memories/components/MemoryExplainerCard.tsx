import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { memoryCardStyle, memoryLabelStyle, memorySectionTitleStyle } from '../memoryUiShared';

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
  focus?: 'global' | 'project' | 'agency' | 'agent';
};

export function MemoryExplainerCard({ compact = false, focus = 'global' }: MemoryExplainerCardProps) {
  const focusLine =
    focus === 'project'
      ? 'Neste projeto, a memória principal e as entradas granulares do escopo projeto entram automaticamente no prompt dos agentes.'
      : focus === 'agency'
        ? 'Quando uma agência executa, memórias da agência, do projeto e do usuário podem ser injetadas conforme o contexto.'
        : focus === 'agent'
          ? 'Cada agente pode ter memória própria, além das camadas de projeto, agência e usuário.'
          : 'O MemPalace organiza contexto persistente em camadas. A memória principal guia o comportamento; as granulares guardam fatos pesquisáveis.';

  return (
    <div style={memoryCardStyle}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <Icon name="DB" size="sm" style={{ color: 'var(--lk-accent)', marginTop: 2, flexShrink: 0 }} />
        <div style={{ minWidth: 0 }}>
          <div style={memorySectionTitleStyle}>Como funciona o MemPalace</div>
          <p style={{ fontSize: 12.5, color: 'var(--lk-fg-3)', margin: '6px 0 0', lineHeight: 1.5 }}>{focusLine}</p>
        </div>
      </div>

      {!compact && (
        <div style={gridStyle}>
          <div style={layerStyle}>
            <div style={memoryLabelStyle}>Memória principal</div>
            <div style={{ fontSize: 12.5, color: 'var(--lk-fg-2)', marginTop: 6, lineHeight: 1.45 }}>
              Diretrizes consolidadas injetadas automaticamente no system prompt. O Memory Manager atualiza a partir das granulares.
            </div>
          </div>
          <div style={layerStyle}>
            <div style={memoryLabelStyle}>Memórias granulares</div>
            <div style={{ fontSize: 12.5, color: 'var(--lk-fg-2)', marginTop: 6, lineHeight: 1.45 }}>
              Fatos, decisões e correções pesquisáveis. Uma amostra recente ou relevante entra no prompt; o restante via{' '}
              <code style={{ fontSize: 11 }}>query_memories</code>.
            </div>
          </div>
        </div>
      )}

      {!compact && (
        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-4)', marginTop: 10, lineHeight: 1.45 }}>
          Precedência em conflitos: agente → agência → projeto → usuário/global.
        </div>
      )}
    </div>
  );
}
