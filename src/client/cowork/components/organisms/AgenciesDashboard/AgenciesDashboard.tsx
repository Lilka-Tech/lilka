import type React from 'react';
import { trpc } from '@/client/shared/service';
import { useFilteredList } from '@/client/shared/hooks/useFilteredList';
import { Badge } from '@/client/shared/components/atoms/Badge';
import { Typography } from '@/client/shared/components/atoms/Typography';
import { Card } from '@/client/shared/components/molecules/Card';
import { EmptyState } from '@/client/shared/components/molecules/EmptyState';
import { FormField } from '@/client/shared/components/molecules/FormField';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import './AgenciesDashboard.css';

export const AgenciesDashboard: React.FC = () => {
  const { data: agencies, isLoading, error } = trpc.agencyRouter.queryAgencies.useQuery();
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
    <div className="lilka-agencies-dashboard">
      <PanelHeader title="Agencias" icon="network" onActionClick={() => setActivePanel('CREATE_AGENCY')} actionLabel="Nova Agência" />
      <div className="agencies-content">
        <div className="agencies-header-actions">
          <Typography variant="body" color="surface-variant">
            Gerencie as agencias de aplicativos disponiveis no sistema.
          </Typography>
        </div>

        <FormField
          placeholder="Buscar agência por nome..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="agencies-list">
          {isLoading ? (
            <Typography variant="body" color="surface-variant">
              Carregando agencias...
            </Typography>
          ) : error ? (
            <Typography variant="body" color="error">
              Erro ao carregar agencias: {error.message}
            </Typography>
          ) : filtered.length > 0 ? (
            filtered.map((agency) => (
              <Card
                key={agency.id}
                variant="outlined"
                onClick={() => handleViewAgency(agency.id)}
              >
                <Typography variant="title">{agency.name}</Typography>
                <Typography variant="body" color="surface-variant">
                  {agency.description}
                </Typography>
                <div className="agency-card-badges">
                  <Badge
                    label={`${(agency.steps as unknown[] | undefined)?.length || 0} etapa(s)`}
                    variant="outline"
                    size="sm"
                  />
                  {agency.outputPath && (
                    <Badge label={agency.outputPath} variant="outline" size="sm" />
                  )}
                </div>
              </Card>
            ))
          ) : (
            <EmptyState
              icon="network"
              title="Nenhuma agência encontrada."
              subtitle="Clique em 'Nova Agência' para criar uma."
            />
          )}
        </div>
      </div>
    </div>
  );
};
