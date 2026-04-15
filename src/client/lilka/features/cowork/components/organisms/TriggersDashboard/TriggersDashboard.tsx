import type React from 'react';
import { useRef, useState } from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { Card } from '@/client/lilka/components/molecules/Card';
import { EmptyState } from '@/client/lilka/components/molecules/EmptyState';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { Badge } from '@/client/lilka/components/ui/badge';
import { Button } from '@/client/lilka/components/ui/button';
import { useFilteredList } from '@/client/lilka/hooks/useFilteredList';
import { trpc } from '@/client/lilka/service';
import type { TriggerDto } from '@/server/lilka/triggers/domain/dtos/trigger.dto';
import { PanelHeader } from '../../PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import { TriggerFormFields } from './TriggerFormFields';
import type { TriggerForm } from './trigger-form.types';
import { DEFAULT_FILE_WATCH_FORM } from './trigger-form.types';
import {
  triggerCardBadges,
  triggerCardHeader,
  triggerCardHeaderBadges,
  triggerForm,
  triggerFormActions,
  triggersContent,
  triggersHeaderActions,
  triggersList,
  triggersRoot,
} from './triggers-styles';

const emptyForm: TriggerForm = DEFAULT_FILE_WATCH_FORM;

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
    if (!form.agencyId) return;
    if (form.type === 'file-watch') {
      if (!form.folderPath) return;
      createTrigger.mutate({
        type: 'file-watch',
        folderPath: form.folderPath,
        agencyId: form.agencyId,
        isActive: form.isActive,
        watchForAdditions: form.watchForAdditions,
        watchForModifications: form.watchForModifications,
        filePattern: form.filePattern || undefined,
      });
    } else {
      if (!form.cronExpression) return;
      createTrigger.mutate({
        type: 'cron',
        cronExpression: form.cronExpression,
        agencyId: form.agencyId,
        isActive: form.isActive,
        timezone: form.timezone || undefined,
      });
    }
  };

  const getAgencyName = (agencyId: string) =>
    agencies?.find((a) => a.id === agencyId)?.name || agencyId;

  const isSubmitDisabled = () => {
    if (!form.agencyId || createTrigger.isPending) return true;
    if (form.type === 'file-watch') return !form.folderPath;
    return !form.cronExpression;
  };

  const triggerList: TriggerDto[] = triggers ?? [];
  const { filtered, search, setSearch } = useFilteredList({
    items: triggerList.length > 0 ? triggerList : undefined,
    searchFields: ['folderPath', 'cronExpression'],
    sortField: 'agencyId',
  });

  const getTriggerTitle = (trigger: TriggerDto) => {
    if (trigger.type === 'cron') return trigger.cronExpression || 'Cron Trigger';
    return trigger.folderPath || 'File Watch Trigger';
  };

  return (
    <div className={triggersRoot}>
      <PanelHeader
        title="Triggers"
        icon="zap"
        onActionClick={() => {
          setShowForm(!showForm);
          if (showForm) resetForm();
        }}
        actionLabel={showForm ? 'Cancelar' : 'Novo Trigger'}
      />
      <div className={triggersContent}>
        <div className={triggersHeaderActions}>
          <Typography variant="body" color="surface-variant">
            Configure triggers que disparam agências automaticamente.
          </Typography>
        </div>

        {showForm && (
          <div ref={formRef} className={triggerForm}>
            <Typography variant="label">Novo Trigger</Typography>
            <TriggerFormFields
              form={form}
              onChange={(newForm) => setForm(newForm)}
              agencies={agencies}
            />
            <div className={triggerFormActions}>
              <Button
                variant="primary"
                size="sm"
                onClick={handleSubmit}
                disabled={isSubmitDisabled()}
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
        <div className={triggersList}>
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
              <Card
                key={trigger.id}
                variant="outlined"
                className="trigger-card"
                onClick={() => {
                  setSelectedTriggerId(trigger.id);
                  setActivePanel('TRIGGER_DETAIL');
                }}
              >
                <div className={triggerCardHeader}>
                  <Typography variant="body">{getTriggerTitle(trigger)}</Typography>
                  <div className={triggerCardHeaderBadges}>
                    <Badge
                      label={trigger.type === 'cron' ? 'Cron' : 'File Watch'}
                      variant="primary"
                      size="sm"
                    />
                    <Badge
                      label={trigger.isActive ? 'Ativo' : 'Inativo'}
                      variant={trigger.isActive ? 'secondary' : 'outline'}
                      size="sm"
                    />
                  </div>
                </div>
                <div className={triggerCardBadges}>
                  <Badge
                    label={`Agência: ${getAgencyName(trigger.agencyId)}`}
                    variant="primary"
                    size="sm"
                  />
                  {trigger.type === 'file-watch' && (
                    <>
                      {trigger.watchForAdditions && (
                        <Badge label="Adições" variant="outline" size="sm" />
                      )}
                      {trigger.watchForModifications && (
                        <Badge label="Modificações" variant="outline" size="sm" />
                      )}
                      {trigger.filePattern && (
                        <Badge
                          label={`Padrão: ${trigger.filePattern}`}
                          variant="outline"
                          size="sm"
                        />
                      )}
                    </>
                  )}
                  {trigger.type === 'cron' && trigger.timezone && (
                    <Badge label={`TZ: ${trigger.timezone}`} variant="outline" size="sm" />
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
