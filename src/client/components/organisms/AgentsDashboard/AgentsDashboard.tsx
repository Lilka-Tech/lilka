import type React from 'react';
import { trpc } from '../../../service';
import { Badge } from '../../atoms/Badge/Badge';
import { Typography } from '../../atoms/Typography/Typography';
import { Card } from '../../molecules/Card/Card';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import './AgentsDashboard.css';

export const AgentsDashboard: React.FC = () => {
  const { data: agents, isLoading, error } = trpc.agentRouter.queryAgents.useQuery();
  const { setActivePanel, setSelectedAgentId } = useWorkspace();

  return (
    <div className="lilka-agents-dashboard">
      <PanelHeader title="Agentes" icon="folder" onActionClick={() => setActivePanel('CREATE_AGENT')} actionLabel="Novo Agente" />
      <div className="agents-content">
        <div className="agents-header-actions">
          <Typography variant="body" color="surface-variant">
            Gerencie os agentes de inteligência artificial disponíveis no sistema.
          </Typography>
        </div>

        <div className="agents-list">
          {isLoading ? (
            <Typography variant="body" color="surface-variant">
              Carregando agentes...
            </Typography>
          ) : error ? (
            <Typography variant="body" color="error">
              Erro ao carregar agentes: {error.message}
            </Typography>
          ) : agents && agents.length > 0 ? (
            agents.map((agent) => (
              <Card
                key={agent.id}
                variant="outlined"
                onClick={() => {
                  setSelectedAgentId(agent.id);
                  setActivePanel('AGENT_DETAIL');
                }}
              >
                <Typography variant="title">{agent.name}</Typography>
                <Typography variant="body" color="surface-variant">
                  {agent.description}
                </Typography>
                {(agent as any).model?.name && (
                  <div className="agent-card-badges">
                    <Badge label={(agent as any).model.name} variant="outline" size="sm" />
                  </div>
                )}
              </Card>
            ))
          ) : (
            <Typography variant="body" color="surface-variant">
              Nenhum agente encontrado. Clique em "Novo Agente" para criar um.
            </Typography>
          )}
        </div>
      </div>
    </div>
  );
};
