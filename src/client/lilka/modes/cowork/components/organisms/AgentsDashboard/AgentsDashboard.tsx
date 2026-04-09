import type React from 'react';
import { Badge } from '@/client/lilka/components/atoms/Badge';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import { Card } from '@/client/lilka/components/molecules/Card';
import { EmptyState } from '@/client/lilka/components/molecules/EmptyState';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { useFilteredList } from '@/client/lilka/hooks/useFilteredList';
import { trpc } from '@/client/lilka/service';
import { ModalityBadges } from '../../atoms/ModalityBadges/ModalityBadges';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import './AgentsDashboard.css';

type AgentWithModel = {
  model?: { name: string } | null;
  inputModalities?: string[] | null;
  outputModalities?: string[] | null;
};

export const AgentsDashboard: React.FC = () => {
  const { data: agents, isLoading, error } = trpc.agentRouter.queryAgents.useQuery();
  const { setActivePanel, setSelectedAgentId } = useWorkspace();
  const { filtered, search, setSearch } = useFilteredList({
    items: agents,
    searchFields: ['name'],
  });

  return (
    <div className="lilka-agents-dashboard">
      <PanelHeader
        title="Agentes"
        icon="bot"
        onActionClick={() => setActivePanel('CREATE_AGENT')}
        actionLabel="Novo Agente"
      />
      <div className="agents-content">
        <div className="agents-header-actions">
          <Typography variant="body" color="surface-variant">
            Gerencie os agentes de inteligência artificial disponíveis no sistema.
          </Typography>
        </div>

        <FormField
          placeholder="Buscar agente por nome..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="agents-list">
          {isLoading ? (
            <Typography variant="body" color="surface-variant">
              Carregando agentes...
            </Typography>
          ) : error ? (
            <Typography variant="body" color="error">
              Erro ao carregar agentes: {error.message}
            </Typography>
          ) : filtered.length > 0 ? (
            filtered.map((agent) => (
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
                {(agent as AgentWithModel).model?.name && (
                  <div className="agent-card-badges">
                    <Badge
                      label={(agent as AgentWithModel).model!.name}
                      variant="outline"
                      size="sm"
                    />
                  </div>
                )}
                <ModalityBadges
                  inputModalities={(agent as AgentWithModel).inputModalities ?? null}
                  outputModalities={(agent as AgentWithModel).outputModalities ?? null}
                  compact
                />
              </Card>
            ))
          ) : (
            <EmptyState
              icon="bot"
              title="Nenhum agente encontrado."
              subtitle='Clique em "Novo Agente" para criar um.'
            />
          )}
        </div>
      </div>
    </div>
  );
};
