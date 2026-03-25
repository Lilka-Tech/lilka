import type React from 'react';
import { trpc } from '../../../service';
import { Badge } from '../../atoms/Badge/Badge';
import { Typography } from '../../atoms/Typography/Typography';
import { Card } from '../../molecules/Card/Card';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import './AgenciesDashboard.css';

export const AgenciesDashboard: React.FC = () => {
  const { data: agencies, isLoading, error } = trpc.agencyRouter.queryAgencies.useQuery();
  const { setActivePanel, setSelectedAgencyId } = useWorkspace();

  const handleViewAgency = (agencyId: string) => {
    setSelectedAgencyId(agencyId);
    setActivePanel('AGENCY_DETAIL');
  };

  return (
    <div className="lilka-agencies-dashboard">
      <PanelHeader title="Agencias" icon="folder" onActionClick={() => setActivePanel('CREATE_AGENCY')} actionLabel="Nova Agência" />
      <div className="agencies-content">
        <div className="agencies-header-actions">
          <Typography variant="body" color="surface-variant">
            Gerencie as agencias de aplicativos disponiveis no sistema.
          </Typography>
        </div>

        <div className="agencies-list">
          {isLoading ? (
            <Typography variant="body" color="surface-variant">
              Carregando agencias...
            </Typography>
          ) : error ? (
            <Typography variant="body" color="error">
              Erro ao carregar agencias: {error.message}
            </Typography>
          ) : agencies && agencies.length > 0 ? (
            agencies.map((agency) => (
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
            <Typography variant="body" color="surface-variant">
              Nenhuma agencia encontrada. Clique em "Nova Agencia" para criar uma.
            </Typography>
          )}
        </div>
      </div>
    </div>
  );
};
