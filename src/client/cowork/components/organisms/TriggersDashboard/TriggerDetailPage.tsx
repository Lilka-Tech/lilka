import type React from 'react';
import { useState, useEffect } from 'react';
import { useConfirm } from '@/client/shared/hooks/useConfirm';
import { trpc } from '@/client/shared/service';
import { Button } from '@/client/shared/components/atoms/Button';
import { Typography } from '@/client/shared/components/atoms/Typography';
import { ConfirmDialog } from '@/client/shared/components/molecules/ConfirmDialog';
import { DetailPageShell } from '../../molecules/DetailPageShell/DetailPageShell';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import { TriggerFormFields } from './TriggerFormFields';
import type { TriggerForm } from './trigger-form.types';
import type { TriggerDto } from '@/server/modules/lilka/triggers/inbound/dtos/trigger.dtos';
import './TriggersDashboard.css';

export const TriggerDetailPage: React.FC = () => {
  const { setActivePanel, selectedTriggerId } = useWorkspace();
  const utils = trpc.useUtils();
  const { confirm, dialogProps } = useConfirm();

  const { data: triggers, isLoading, error } = trpc.triggerRouter.queryTriggers.useQuery();
  const { data: agencies } = trpc.agencyRouter.queryAgencies.useQuery();

  const triggerList: TriggerDto[] = triggers ?? [];
  const trigger = triggerList.find((t) => t.id === selectedTriggerId);

  const [form, setForm] = useState<TriggerForm>({
    folderPath: '',
    agencyId: '',
    isActive: true,
    watchForAdditions: true,
    watchForModifications: false,
    filePattern: '',
  });

  useEffect(() => {
    if (trigger) {
      setForm({
        folderPath: trigger.folderPath,
        agencyId: trigger.agencyId,
        isActive: trigger.isActive ?? true,
        watchForAdditions: trigger.watchForAdditions ?? true,
        watchForModifications: trigger.watchForModifications ?? false,
        filePattern: trigger.filePattern || '',
      });
    }
  }, [trigger?.id]);

  const updateTrigger = trpc.triggerRouter.updateTrigger.useMutation({
    onSuccess: () => {
      utils.triggerRouter.queryTriggers.invalidate();
      setActivePanel('TRIGGERS_DASHBOARD');
    },
  });

  const deleteTrigger = trpc.triggerRouter.deleteTrigger.useMutation({
    onSuccess: () => {
      utils.triggerRouter.queryTriggers.invalidate();
      setActivePanel('TRIGGERS_DASHBOARD');
    },
  });

  const handleSubmit = () => {
    if (!selectedTriggerId || !form.folderPath || !form.agencyId) return;
    updateTrigger.mutate({
      id: selectedTriggerId,
      folderPath: form.folderPath,
      agencyId: form.agencyId,
      isActive: form.isActive,
      watchForAdditions: form.watchForAdditions,
      watchForModifications: form.watchForModifications,
      filePattern: form.filePattern || undefined,
    });
  };

  const handleDelete = async () => {
    if (!selectedTriggerId) return;
    const confirmed = await confirm({
      title: 'Excluir Trigger',
      message: 'Excluir este trigger?',
      confirmLabel: 'Excluir',
    });
    if (confirmed) deleteTrigger.mutate(selectedTriggerId);
  };

  if (!selectedTriggerId || isLoading || error || !trigger) {
    return (
      <DetailPageShell
        title="Detalhes do Trigger"
        icon="zap"
        isSelected={!!selectedTriggerId}
        isLoading={isLoading}
        error={error || (!isLoading && !trigger)}
        entityName="trigger"
        onBack={() => setActivePanel('TRIGGERS_DASHBOARD')}
        wrapperClassName="lilka-triggers-dashboard"
      >
        <div />
      </DetailPageShell>
    );
  }

  return (
    <div className="lilka-triggers-dashboard">
      <PanelHeader
        title={trigger.folderPath || 'Trigger'}
        icon="zap"
        onBack={() => setActivePanel('TRIGGERS_DASHBOARD')}
      />
      <div className="triggers-content">
        <div className="trigger-form trigger-form--editing">
          <Typography variant="label">Editar Trigger</Typography>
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
              disabled={!form.folderPath || !form.agencyId || updateTrigger.isPending}
            >
              Salvar
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleDelete}
              disabled={deleteTrigger.isPending}
              style={{ color: 'var(--error)' }}
            >
              Excluir Trigger
            </Button>
          </div>
        </div>
      </div>
      <ConfirmDialog {...dialogProps} />
    </div>
  );
};
