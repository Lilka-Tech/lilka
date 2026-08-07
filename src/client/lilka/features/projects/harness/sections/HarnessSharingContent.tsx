import { Icon } from '@/client/lilka/components/atoms/Icon';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { harnessEntityGridStyle, harnessEntityItemStyle } from '../../harnessUiShared';

const sharedBoundaryItems = [
  'Prompts, Commands, skills e requisitos de modelo',
  'Conversas, tasks, comentários e traces',
  'Sessões Browser sem cookies autenticados',
  'Metadados de gravações e memórias',
  'Triggers e melhorias para revisão local',
] as const;

const privateBoundaryItems = [
  'Providers e API keys',
  'Conexões OAuth e tokens',
  'Cookies e sessões Browser autenticadas',
  'Arquivos e caminhos locais',
] as const;

export function HarnessSharingContent() {
  return (
    <>
      <div style={harnessEntityGridStyle}>
        <div style={harnessEntityItemStyle}>
          <Icon name="Check" size="sm" style={{ color: 'var(--lk-ok)', flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>Compartilhado com a equipe</div>
            <ul style={{ margin: '6px 0 0', paddingLeft: 16, color: 'var(--lk-fg-2)', fontSize: 11.5, lineHeight: 1.55 }}>
              {sharedBoundaryItems.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
        <div style={harnessEntityItemStyle}>
          <Icon name="Lock" size="sm" style={{ color: 'var(--lk-info)', flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>Permanece privado neste computador</div>
            <ul style={{ margin: '6px 0 0', paddingLeft: 16, color: 'var(--lk-fg-2)', fontSize: 11.5, lineHeight: 1.55 }}>
              {privateBoundaryItems.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      <InlineStatus compact role="note">
        Quando o pacote chega em outro computador, o modelo é escolhido localmente conforme os requisitos do agente. Triggers e melhorias importados permanecem
        em revisão até uma ação explícita.
      </InlineStatus>
    </>
  );
}
