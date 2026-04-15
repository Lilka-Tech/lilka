import type React from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { Card } from '@/client/lilka/components/molecules/Card';
import { EmptyState } from '@/client/lilka/components/molecules/EmptyState';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { Badge } from '@/client/lilka/components/ui/badge';
import { useFilteredList } from '@/client/lilka/hooks/useFilteredList';
import { trpc } from '@/client/lilka/service';
import { ModalityBadges } from '../../ModalityBadges/ModalityBadges';
import { PanelHeader } from '../../PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';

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
    <div className="flex flex-1 flex-col h-full">
      <PanelHeader
        title="Agentes"
        icon="bot"
        onActionClick={() => setActivePanel('CREATE_AGENT')}
        actionLabel="Novo Agente"
      />
      <div className="flex flex-1 flex-col gap-[var(--spacing-4)] overflow-y-auto p-[var(--spacing-4)]">
        <div className="flex items-center justify-between">
          <Typography variant="body" color="surface-variant">
            Gerencie os agentes de inteligência artificial disponíveis no sistema.
          </Typography>
        </div>

        <FormField
          placeholder="Buscar agente por nome..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="flex flex-col gap-[var(--spacing-2)]">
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
                  <div className="flex flex-wrap gap-[var(--spacing-2)]">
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
