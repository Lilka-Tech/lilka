import type React from 'react';
import { trpc } from '../../../service';
import { Button } from '../../atoms/Button/Button';
import { Typography } from '../../atoms/Typography/Typography';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import './AgentsDashboard.css';

export const AgentsDashboard: React.FC = () => {
  const { data: agents, isLoading, error } = trpc.agentRouter.queryAgents.useQuery();
  const { setActivePanel, setSelectedAgentId } = useWorkspace();

  return (
    <div className="lilka-agents-dashboard">
      <PanelHeader title="Agentes" icon="folder" />
      <div className="agents-content">
        <div className="agents-header-actions">
          <Typography variant="body" color="surface-variant" className="agents-desc">
            Gerencie os agentes de inteligência artificial disponíveis no sistema.
          </Typography>
          <Button variant="primary" onClick={() => setActivePanel('CREATE_AGENT')}>
            Novo Agente
          </Button>
        </div>

        <div className="agents-list">
          {isLoading ? (
            <div className="agent-card-empty">
              <Typography variant="body" color="surface-variant">
                Carregando agentes...
              </Typography>
            </div>
          ) : error ? (
            <div className="agent-card-empty">
              <Typography variant="body" color="error">
                Erro ao carregar agentes: {error.message}
              </Typography>
            </div>
          ) : agents && agents.length > 0 ? (
            agents.map((agent) => (
              <div
                key={agent.id}
                className="agent-card"
                onClick={() => {
                  setSelectedAgentId(agent.id);
                  setActivePanel('AGENT_DETAIL');
                }}
                style={{
                  padding: '16px',
                  border: '1px solid var(--surface-variant)',
                  borderRadius: '8px',
                  cursor: 'pointer',
                }}
              >
                <Typography variant="title">{agent.name}</Typography>
                <Typography variant="body" color="surface-variant">
                  {agent.description}
                </Typography>
              </div>
            ))
          ) : (
            <div className="agent-card-empty">
              <Typography variant="body" color="surface-variant">
                Nenhum agente encontrado. Clique em "Novo Agente" para criar um.
              </Typography>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
