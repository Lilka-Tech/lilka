import { Icon } from '@/client/lilka/components/atoms/Icon';
import { harnessEntityGridStyle, harnessEntityItemStyle } from '../../harnessUiShared';

const sharedBoundaryItems = [
  'Prompts, Commands, skills e requisitos de modelo',
  'Metadados de providers e modelos: nome, endpoint e requisitos de autenticação',
  'Conversas, tasks, comentários e traces',
  'Metadados de gravações',
  'Triggers e melhorias para revisão local',
] as const;

const privateBoundaryItems = [
  'API keys e valores de autenticação dos providers',
  'Conexões OAuth e tokens',
  'Arquivos e caminhos locais',
  'Memórias do usuário e dos projetos',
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
      <p style={{ margin: 0, color: 'var(--lk-fg-3)', fontSize: 12, lineHeight: 1.5 }}>
        O harness compartilhado é versionado via Git em um único local por projeto: embutido em <code>.lilka/</code> na pasta do projeto ou em um repositório de
        harness dedicado (ideal para workspaces com vários repositórios Git). Cada projeto tem exatamente um harness, e um repositório dedicado pertence a um
        único projeto. Configure o local na aba de Configuração.
      </p>
      <p style={{ margin: 0, color: 'var(--lk-fg-3)', fontSize: 12, lineHeight: 1.5 }}>
        Configure os providers e modelos no computador de destino antes de executar os agentes importados. Triggers importados permanecem desativados até serem
        revisados.
      </p>
    </>
  );
}
