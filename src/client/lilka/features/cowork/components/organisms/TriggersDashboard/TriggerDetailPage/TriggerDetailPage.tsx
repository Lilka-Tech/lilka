import { DetailPageShell } from '@client/lilka/features/cowork/components/DetailPageShell/DetailPageShell';
import { PanelHeader } from '@client/lilka/features/cowork/components/PanelHeader/PanelHeader';
import { useWorkspace } from '@client/lilka/features/cowork/components/pages/Workspace/WorkspaceContext';
import type React from 'react';
import { useEffect, useState } from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { Button } from '@/client/lilka/components/ui/button';
import { useConfirm } from '@/client/lilka/hooks/useConfirm';
import { trpc } from '@/client/lilka/service';
import type { TriggerDto } from '@/server/lilka/triggers/domain/dtos/trigger.dto';
import { cn } from '@/client/lilka/lib/utils';
import { TriggerFormFields } from '../TriggerFormFields';
import type { TriggerForm } from '../trigger-form.types';
import { DEFAULT_FILE_WATCH_FORM } from '../trigger-form.types';
import {
  triggerForm,
  triggerFormActions,
  triggerFormEditing,
  triggersContent,
  triggersRoot,
} from '../triggers-styles';

export const TriggerDetailPage: React.FC = () => {
  const { setActivePanel, selectedTriggerId } = useWorkspace();
  const utils = trpc.useUtils();
  const { confirm, dialogProps } = useConfirm();

  const { data: triggers, isLoading, error } = trpc.triggerRouter.queryTriggers.useQuery();
  const { data: agencies } = trpc.agencyRouter.queryAgencies.useQuery();

  const triggerList: TriggerDto[] = triggers ?? [];
  const trigger = triggerList.find((t) => t.id === selectedTriggerId);

  const [form, setForm] = useState<TriggerForm>(DEFAULT_FILE_WATCH_FORM);

  useEffect(() => {
    if (!trigger) return;
    const triggerType = trigger.type ?? 'file-watch';
    if (triggerType === 'cron') {
      setForm({
        type: 'cron',
        cronExpression: trigger.cronExpression || '',
        timezone: trigger.timezone || '',
        agencyId: trigger.agencyId,
        isActive: trigger.isActive ?? true,
      });
    } else {
      setForm({
        type: 'file-watch',
        folderPath: trigger.folderPath || '',
        agencyId: trigger.agencyId,
        isActive: trigger.isActive ?? true,
        watchForAdditions: trigger.watchForAdditions ?? true,
        watchForModifications: trigger.watchForModifications ?? false,
        filePattern: trigger.filePattern || '',
      });
    }
  }, [
    trigger,
    trigger?.type,
    trigger?.cronExpression,
    trigger?.timezone,
    trigger?.agencyId,
    trigger?.isActive,
    trigger?.folderPath,
    trigger?.watchForAdditions,
    trigger?.watchForModifications,
    trigger?.filePattern,
  ]);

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
    if (!selectedTriggerId || !form.agencyId) return;
    if (form.type === 'file-watch') {
      if (!form.folderPath) return;
      updateTrigger.mutate({
        id: selectedTriggerId,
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
      updateTrigger.mutate({
        id: selectedTriggerId,
        type: 'cron',
        cronExpression: form.cronExpression,
        agencyId: form.agencyId,
        isActive: form.isActive,
        timezone: form.timezone || undefined,
      });
    }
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

  const isSubmitDisabled = () => {
    if (!form.agencyId || updateTrigger.isPending) return true;
    if (form.type === 'file-watch') return !form.folderPath;
    return !form.cronExpression;
  };

  const getHeaderTitle = () => {
    if (!trigger) return 'Trigger';
    if (trigger.type === 'cron') return trigger.cronExpression || 'Cron Trigger';
    return trigger.folderPath || 'File Watch Trigger';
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
        wrapperClassName={triggersRoot}
      >
        <div />
      </DetailPageShell>
    );
  }

  return (
    <div className={triggersRoot}>
      <PanelHeader
        title={getHeaderTitle()}
        icon="zap"
        onBack={() => setActivePanel('TRIGGERS_DASHBOARD')}
      />
      <div className={triggersContent}>
        <div className={cn(triggerForm, triggerFormEditing)}>
          <Typography variant="label">Editar Trigger</Typography>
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
