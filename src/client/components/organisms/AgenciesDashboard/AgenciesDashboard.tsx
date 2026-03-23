import type React from 'react';
import { trpc } from '../../../service';
import { Button } from '../../atoms/Button/Button';
import { Typography } from '../../atoms/Typography/Typography';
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
      <PanelHeader title="Agências" icon="folder" />
      <div className="agencies-content">
        <div className="agencies-header-actions">
          <Typography variant="body" color="surface-variant" className="agencies-desc">
            Gerencie as agências de aplicativos disponíveis no sistema.
          </Typography>
          <Button variant="primary" onClick={() => setActivePanel('CREATE_AGENCY')}>
            Nova Agência
          </Button>
        </div>

        <div className="agencies-list">
          {isLoading ? (
            <div className="agency-card-empty">
              <Typography variant="body" color="surface-variant">
                Carregando agências...
              </Typography>
            </div>
          ) : error ? (
            <div className="agency-card-empty">
              <Typography variant="body" color="error">
                Erro ao carregar agências: {error.message}
              </Typography>
            </div>
          ) : agencies && agencies.length > 0 ? (
            agencies.map((agency) => (
              <div
                key={agency.id}
                className="agency-card"
                onClick={() => handleViewAgency(agency.id)}
                style={{
                  cursor: 'pointer',
                  padding: '16px',
                  border: '1px solid var(--surface-variant)',
                  borderRadius: '8px',
                }}
              >
                <Typography variant="title">{agency.name}</Typography>
                <Typography variant="body" color="surface-variant">
                  {agency.description}
                </Typography>
                <Typography
                  variant="label"
                  color="surface-variant"
                  style={{ marginTop: '8px', fontSize: '12px' }}
                >
                  {agency.steps?.length || 0} etapa(s) • {agency.outputPath}
                </Typography>
              </div>
            ))
          ) : (
            <div className="agency-card-empty">
              <Typography variant="body" color="surface-variant">
                Nenhuma agência encontrada. Clique em "Nova Agência" para criar uma.
              </Typography>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
