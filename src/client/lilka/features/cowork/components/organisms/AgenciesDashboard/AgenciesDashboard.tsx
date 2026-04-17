import type React from 'react';
import { Card } from '@/client/lilka/components/molecules/Card';
import { EmptyState } from '@/client/lilka/components/molecules/EmptyState';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { Badge } from '@/client/lilka/components/ui/badge';
import { Typography } from '@/client/lilka/components/ui/typography';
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
    <div className="flex flex-1 flex-col h-full">
      <PanelHeader title="Agências" icon="network" onActionClick={() => setActivePanel('CREATE_AGENCY')} actionLabel="Nova Agência" />
      <div className="flex flex-1 flex-col gap-[var(--spacing-4)] overflow-y-auto p-[var(--spacing-4)]">
        <div className="flex items-center justify-between">
          <Typography variant="body" color="surface-variant">
            Gerencie as agências de aplicativos disponíveis no sistema.
          </Typography>
        </div>

        <FormField placeholder="Buscar agência por nome..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="flex flex-col gap-[var(--spacing-2)]">
          {isLoading ? (
            <Typography variant="body" color="surface-variant">
              Carregando agências...
            </Typography>
          ) : error ? (
            <Typography variant="body" color="error">
              Erro ao carregar agências: {error.message}
            </Typography>
          ) : filtered.length > 0 ? (
            filtered.map((agency) => (
              <Card key={agency.id} variant="outlined" onClick={() => handleViewAgency(agency.id)}>
                <Typography variant="title">{agency.name}</Typography>
                <Typography variant="body" color="surface-variant">
                  {agency.description}
                </Typography>
                <div className="flex flex-wrap gap-[var(--spacing-2)]">
                  <Badge label={`${(agency.steps as unknown[] | undefined)?.length || 0} etapa(s)`} variant="outline" size="sm" />
                  {agency.outputPath && <Badge label={agency.outputPath} variant="outline" size="sm" />}
                </div>
              </Card>
            ))
          ) : (
            <EmptyState icon="network" title="Nenhuma agência encontrada." subtitle="Clique em 'Nova Agência' para criar uma." />
          )}
        </div>
      </div>
    </div>
  );
};
