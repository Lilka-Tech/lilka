import type React from 'react';
import { trpc } from '../../../service';
import { Badge } from '../../atoms/Badge/Badge';
import { Icon } from '../../atoms/Icon/Icon';
import { Typography } from '../../atoms/Typography/Typography';
import { Card } from '../../molecules/Card/Card';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import './AgencyDashboard.css';

export const AgencyDashboard: React.FC = () => {
  const { data: agencies, isLoading, error } = trpc.agencyRouter.queryAgencies.useQuery();
  const { setActivePanel } = useWorkspace();

  return (
    <div className="lilka-agency-dash">
      <PanelHeader
        title="Agências (Aplicativos)"
        icon="folder"
        onActionClick={() => setActivePanel('CREATE_AGENCY')}
        actionLabel="Nova Agência"
      />

      <div className="dash-content">
        <Typography variant="body" color="surface-variant" className="dash-desc">
          Gerencie e interaja com suas agências operacionais.
        </Typography>

        {isLoading && <Typography variant="body">Carregando agências...</Typography>}
        {error && (
          <Typography variant="body" color="error">
            Erro ao carregar agências: {error.message}
          </Typography>
        )}

        <div className="agents-grid">
          {agencies?.map((agency) => (
            <Card key={agency.id} variant="elevated" onClick={() => {}}>
              <div className="agent-card-header">
                <Icon name="code" size={24} className="agent-icon" />
                <Badge label="Active" variant="secondary" size="sm" />
              </div>
              <Typography variant="title">{agency.name}</Typography>
              <Typography variant="label" color="surface-variant">
                {agency.description || 'No description'}
              </Typography>
            </Card>
          ))}
          {!isLoading && (!agencies || agencies.length === 0) && (
            <Typography variant="body" color="surface-variant">
              Nenhuma agência encontrada no banco de dados.
            </Typography>
          )}
        </div>
      </div>
    </div>
  );
};
