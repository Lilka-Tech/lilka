import type React from 'react';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { Button } from '@/client/lilka/components/ui/button';
import { Icon } from '@/client/lilka/components/ui/icon';
import { useAgentsData } from '@/client/lilka/features/cowork/hooks/useAgentsData';
import { useFilteredList } from '@/client/lilka/hooks/useFilteredList';
import { PanelHeader } from '../../PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';

type AgentWithModel = {
  model?: { name: string } | null;
  inputModalities?: string[] | null;
  outputModalities?: string[] | null;
};

export const AgentsDashboard: React.FC = () => {
  const { agents, isLoading, error } = useAgentsData();
  const { setActivePanel, setSelectedAgentId } = useWorkspace();
  const { filtered, search, setSearch } = useFilteredList({
    items: agents,
    searchFields: ['name'],
  });

  return (
    <div className="flex h-full flex-1 flex-col">
      <PanelHeader
        title="Agentes"
        subtitle="Agentes de IA disponíveis para orquestração."
        icon="bot"
        onActionClick={() => setActivePanel('CREATE_AGENT')}
        actionLabel="Novo Agente"
      />
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-6 py-6 md:px-8 md:py-8">
        <FormField placeholder="Buscar agente por nome..." value={search} onChange={(e) => setSearch(e.target.value)} />

        {isLoading ? (
          <p className="m-0 font-editorial text-sm italic text-fg-muted">Carregando agentes...</p>
        ) : error ? (
          <p className="m-0 font-editorial text-sm italic text-[var(--error)]">Erro ao carregar agentes: {error.message}</p>
        ) : filtered.length > 0 ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {filtered.map((agent) => {
              const typed = agent as AgentWithModel;
              const modalities = (typed.inputModalities ?? []).slice(0, 3);
              return (
                <li key={agent.id} className="border-b border-border last:border-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAgentId(agent.id);
                      setActivePanel('AGENT_DETAIL');
                    }}
                    className="flex w-full flex-col items-start px-0 py-4 text-left transition duration-fast ease-out hover:bg-surface"
                  >
                    <span className="font-semibold text-fg">{agent.name}</span>
                    {agent.description && <span className="mt-1 text-sm leading-[1.55] text-fg-muted">{agent.description}</span>}
                    <span className="mt-2 flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
                      {typed.model?.name && (
                        <>
                          <span className="font-mono text-fg-muted">{typed.model.name}</span>
                          {modalities.length > 0 && <span className="text-fg-subtle">·</span>}
                        </>
                      )}
                      {modalities.map((mod, idx) => (
                        <span key={mod} className="flex items-center gap-2">
                          {idx > 0 && <span className="text-fg-subtle">·</span>}
                          <span className="capitalize">{mod}</span>
                        </span>
                      ))}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
            <Icon name="bot" size={40} className="text-fg-subtle" />
            <h3 className="m-0 font-display text-xl text-fg">Nenhum agente encontrado.</h3>
            <p className="m-0 font-editorial text-sm italic text-fg-muted">Crie um agente para começar a montar sua equipe.</p>
            <Button variant="primary" size="sm" onClick={() => setActivePanel('CREATE_AGENT')} className="accent-glow mt-2">
              Novo Agente
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};
