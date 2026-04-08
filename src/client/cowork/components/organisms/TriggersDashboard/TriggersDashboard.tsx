import type React from 'react';
import { useRef, useState } from 'react';
import { trpc } from '@/client/shared/service';
import { useFilteredList } from '@/client/shared/hooks/useFilteredList';
import { Badge } from '@/client/shared/components/atoms/Badge';
import { Button } from '@/client/shared/components/atoms/Button';
import { Typography } from '@/client/shared/components/atoms/Typography';
import { Card } from '@/client/shared/components/molecules/Card';
import { EmptyState } from '@/client/shared/components/molecules/EmptyState';
import { FormField } from '@/client/shared/components/molecules/FormField';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import { TriggerFormFields } from './TriggerFormFields';
import type { TriggerForm } from './trigger-form.types';
import type { TriggerDto } from '@/server/modules/lilka/triggers/inbound/dtos/trigger.dtos';
import './TriggersDashboard.css';

const emptyForm: TriggerForm = {
  folderPath: '',
  agencyId: '',
  isActive: true,
  watchForAdditions: true,
  watchForModifications: false,
  filePattern: '',
};

export const TriggersDashboard: React.FC = () => {
  const { setActivePanel, setSelectedTriggerId } = useWorkspace();
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<TriggerForm>(emptyForm);
  const formRef = useRef<HTMLDivElement>(null);

  const { data: triggers, isLoading, error } = trpc.triggerRouter.queryTriggers.useQuery();
  const { data: agencies } = trpc.agencyRouter.queryAgencies.useQuery();
  const utils = trpc.useUtils();

  const createTrigger = trpc.triggerRouter.createTrigger.useMutation({
    onSuccess: () => {
      utils.triggerRouter.queryTriggers.invalidate();
      resetForm();
    },
  });

  const resetForm = () => {
    setShowForm(false);
    setForm(emptyForm);
  };

  const handleSubmit = () => {
    if (!form.folderPath || !form.agencyId) return;
    createTrigger.mutate({
      folderPath: form.folderPath,
      agencyId: form.agencyId,
      isActive: form.isActive,
      watchForAdditions: form.watchForAdditions,
      watchForModifications: form.watchForModifications,
      filePattern: form.filePattern || undefined,
    });
  };

  const getAgencyName = (agencyId: string) =>
    agencies?.find((a) => a.id === agencyId)?.name || agencyId;

  const triggerList: TriggerDto[] = triggers ?? [];
  const { filtered, search, setSearch } = useFilteredList({
    items: triggerList.length > 0 ? triggerList : undefined,
    searchFields: ['folderPath'],
    sortField: 'folderPath',
  });

  return (
    <div className="lilka-triggers-dashboard">
      <PanelHeader title="Triggers" icon="zap" onActionClick={() => { setShowForm(!showForm); if (showForm) resetForm(); }} actionLabel={showForm ? 'Cancelar' : 'Novo Trigger'} />
      <div className="triggers-content">
        <div className="triggers-header-actions">
          <Typography variant="body" color="surface-variant">
            Configure watchers de arquivos que disparam agencias automaticamente.
          </Typography>
        </div>

        {showForm && (
          <div ref={formRef} className="trigger-form">
            <Typography variant="label">Novo Trigger</Typography>
            <TriggerFormFields
              form={form}
              onChange={(update) => setForm((f) => ({ ...f, ...update }))}
              agencies={agencies}
            />
            <div className="trigger-form-actions">
              <Button
                variant="primary"
                size="sm"
                onClick={handleSubmit}
                disabled={
                  !form.folderPath ||
                  !form.agencyId ||
                  createTrigger.isPending
                }
              >
                Criar
              </Button>
              <Button variant="cancel" size="sm" onClick={resetForm}>
                Cancelar
              </Button>
            </div>
          </div>
        )}

        <FormField
          placeholder="Buscar trigger..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="triggers-list">
          {isLoading ? (
            <Typography variant="body" color="surface-variant">
              Carregando triggers...
            </Typography>
          ) : error ? (
            <Typography variant="body" color="error">
              Erro: {error.message}
            </Typography>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon="zap"
              title="Nenhum trigger configurado."
              subtitle="Clique em 'Novo Trigger' para criar um."
            />
          ) : (
            filtered.map((trigger) => (
              <Card key={trigger.id} variant="outlined" className="trigger-card" onClick={() => { setSelectedTriggerId(trigger.id); setActivePanel('TRIGGER_DETAIL'); }}>
                <div className="trigger-card-header">
                  <Typography variant="body">{trigger.folderPath}</Typography>
                  <Badge
                    label={trigger.isActive ? 'Ativo' : 'Inativo'}
                    variant={trigger.isActive ? 'secondary' : 'outline'}
                    size="sm"
                  />
                </div>
                <div className="trigger-card-badges">
                  <Badge
                    label={`Agência: ${getAgencyName(trigger.agencyId)}`}
                    variant="primary"
                    size="sm"
                  />
                  {trigger.watchForAdditions && (
                    <Badge label="Adições" variant="outline" size="sm" />
                  )}
                  {trigger.watchForModifications && (
                    <Badge label="Modificações" variant="outline" size="sm" />
                  )}
                  {trigger.filePattern && (
                    <Badge label={`Padrão: ${trigger.filePattern}`} variant="outline" size="sm" />
                  )}
                </div>
              </Card>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
