import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import {
  IMPROVEMENT_MANAGER_AGENT_NAME,
  improvementCardStyle,
  improvementLabelStyle,
  improvementSectionTitleStyle,
  SELF_IMPROVEMENT_AGENCY_NAME,
} from '../improvementUiShared';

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

type ImprovementExplainerCardProps = {
  compact?: boolean;
};

export function ImprovementExplainerCard({ compact = false }: ImprovementExplainerCardProps) {
  return (
    <div style={improvementCardStyle}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <Icon name="Sparkles" size="sm" style={{ color: 'var(--lk-accent)', marginTop: 2, flexShrink: 0 }} />
        <div style={{ minWidth: 0 }}>
          <div style={improvementSectionTitleStyle}>Como funciona o Improvement Manager</div>
          <p style={{ fontSize: 12.5, color: 'var(--lk-fg-3)', margin: '6px 0 0', lineHeight: 1.5 }}>
            O agente de sistema <strong style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>{IMPROVEMENT_MANAGER_AGENT_NAME}</strong> analisa conversas
            recentes e propõe melhorias duráveis em prompts de agentes, skills e fluxos de agências. Ele não altera memórias do MemPalace; isso fica com o
            Memory Manager.
          </p>
        </div>
      </div>

      {!compact && (
        <div style={gridStyle}>
          <div style={layerStyle}>
            <div style={improvementLabelStyle}>Agência {SELF_IMPROVEMENT_AGENCY_NAME}</div>
            <div style={{ fontSize: 12.5, color: 'var(--lk-fg-2)', marginTop: 6, lineHeight: 1.45 }}>
              Disparo automático via cron. O passo 1 revisa conversas das últimas ~24h; o passo 2 envia um resumo para a inbox.
            </div>
          </div>
          <div style={layerStyle}>
            <div style={improvementLabelStyle}>Propostas vs. aplicação direta</div>
            <div style={{ fontSize: 12.5, color: 'var(--lk-fg-2)', marginTop: 6, lineHeight: 1.45 }}>
              Com evidência forte, o agente pode aplicar skills ou prompts diretamente. Quando a mudança precisa de revisão, usa a tool{' '}
              <code style={{ fontSize: 11 }}>propose_improvement</code> e a proposta aparece aqui.
            </div>
          </div>
        </div>
      )}

      {!compact && (
        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-4)', marginTop: 10, lineHeight: 1.45 }}>
          Aprovação manual nesta tela, ou automática se você habilitar em Automação abaixo.
        </div>
      )}
    </div>
  );
}
