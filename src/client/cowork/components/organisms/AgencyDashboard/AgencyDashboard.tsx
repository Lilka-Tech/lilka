import type React from 'react';
import { trpc } from '@/client/shared/service';
import { Badge } from '@/client/shared/components/atoms/Badge';
import { Icon } from '@/client/shared/components/atoms/Icon';
import { Typography } from '@/client/shared/components/atoms/Typography';
import { Card } from '@/client/shared/components/molecules/Card';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { usePanel } from '../../pages/Workspace/WorkspaceContext';
import './AgencyDashboard.css';

export const AgencyDashboard: React.FC = () => {
  const { data: agencies, isLoading, error } = trpc.agencyRouter.queryAgencies.useQuery();
  const { setActivePanel } = usePanel();

  return (
    <div className="lilka-agency-dash">
      <PanelHeader
        title="Agências (Aplicativos)"
        icon="network"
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
