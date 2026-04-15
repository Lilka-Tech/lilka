import type React from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { Card } from '@/client/lilka/components/molecules/Card';
import { Badge } from '@/client/lilka/components/ui/badge';
import { trpc } from '@/client/lilka/service';
import { PanelHeader } from '../../PanelHeader/PanelHeader';
import { usePanel } from '../../pages/Workspace/WorkspaceContext';

export const AgencyDashboard: React.FC = () => {
  const { data: agencies, isLoading, error } = trpc.agencyRouter.queryAgencies.useQuery();
  const { setActivePanel } = usePanel();

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-md bg-[hsl(var(--surface-container))]">
      <PanelHeader
        title="Agências (Aplicativos)"
        icon="network"
        onActionClick={() => setActivePanel('CREATE_AGENCY')}
        actionLabel="Nova Agência"
      />

      <div className="flex-1 overflow-y-auto p-[var(--spacing-6)]">
        <Typography variant="body" color="surface-variant" className="mb-[var(--spacing-6)]">
          Gerencie e interaja com suas agências operacionais.
        </Typography>

        {isLoading && <Typography variant="body">Carregando agências...</Typography>}
        {error && (
          <Typography variant="body" color="error">
            Erro ao carregar agências: {error.message}
          </Typography>
        )}

        <div className="grid gap-[var(--spacing-6)] grid-cols-[repeat(auto-fill,minmax(240px,1fr))]">
          {agencies?.map((agency) => (
            <Card key={agency.id} variant="elevated" onClick={() => {}}>
              <div className="flex items-start justify-between">
                <Icon name="code" size={24} className="text-primary" />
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
