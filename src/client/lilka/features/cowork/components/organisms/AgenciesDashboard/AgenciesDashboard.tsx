import type React from 'react';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { Button } from '@/client/lilka/components/ui/button';
import { Icon } from '@/client/lilka/components/ui/icon';
import { useAgenciesData } from '@/client/lilka/features/cowork/hooks/useAgenciesData';
import { useFilteredList } from '@/client/lilka/hooks/useFilteredList';
import { PanelHeader } from '../../PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';

export const AgenciesDashboard: React.FC = () => {
  const { agencies, isLoading, error } = useAgenciesData();
  const { setActivePanel, setSelectedAgencyId } = useWorkspace();
  const { filtered, search, setSearch } = useFilteredList({
    items: agencies,
    searchFields: ['name'],
  });

  const handleViewAgency = (agencyId: string) => {
    setSelectedAgencyId(agencyId);
    setActivePanel('AGENCY_DETAIL');
  };

  return (
    <div className="flex h-full flex-1 flex-col">
      <PanelHeader
        title="Agências"
        subtitle="Gerencie as agências de aplicativos do sistema."
        icon="network"
        onActionClick={() => setActivePanel('CREATE_AGENCY')}
        actionLabel="Nova Agência"
      />
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-6 py-6 md:px-8 md:py-8">
        <FormField placeholder="Buscar agência por nome..." value={search} onChange={(e) => setSearch(e.target.value)} />

        {isLoading ? (
          <p className="m-0 font-editorial text-sm italic text-fg-muted">Carregando agências...</p>
        ) : error ? (
          <p className="m-0 font-editorial text-sm italic text-[var(--error)]">Erro ao carregar agências: {error.message}</p>
        ) : filtered.length > 0 ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {filtered.map((agency) => {
              const stepsCount = (agency.steps as unknown[] | undefined)?.length ?? 0;
              return (
                <li key={agency.id} className="border-b border-border last:border-0">
                  <button
                    type="button"
                    onClick={() => handleViewAgency(agency.id)}
                    className="group flex w-full flex-col items-start px-0 py-4 text-left transition duration-fast ease-out hover:bg-surface"
                  >
                    <span className="font-semibold text-fg">{agency.name}</span>
                    {agency.description && <span className="mt-1 text-sm leading-[1.55] text-fg-muted">{agency.description}</span>}
                    <span className="mt-2 flex items-center gap-2 text-xs text-fg-subtle">
                      <span>
                        {stepsCount} etapa{stepsCount === 1 ? '' : 's'}
                      </span>
                      {agency.outputPath && (
                        <>
                          <span className="text-fg-subtle">·</span>
                          <span className="font-mono">{agency.outputPath}</span>
                        </>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
            <Icon name="network" size={40} className="text-fg-subtle" />
            <h3 className="m-0 font-display text-xl text-fg">Nenhuma agência encontrada.</h3>
            <p className="m-0 font-editorial text-sm italic text-fg-muted">Crie a primeira agência para orquestrar seus agentes.</p>
            <Button variant="primary" size="sm" onClick={() => setActivePanel('CREATE_AGENCY')} className="accent-glow mt-2">
              Nova Agência
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};
