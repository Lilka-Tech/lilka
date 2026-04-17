import { useTriggersData } from '@client/lilka/features/cowork/hooks/useTriggersData';
import type React from 'react';
import { useRef, useState } from 'react';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { Button } from '@/client/lilka/components/ui/button';
import { Icon } from '@/client/lilka/components/ui/icon';
import { useFilteredList } from '@/client/lilka/hooks/useFilteredList';
import { cn } from '@/client/lilka/lib/utils';
import type { TriggerDto } from '@/server/lilka/triggers/domain/dtos/trigger.dto';
import { PanelHeader } from '../../PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import { TriggerFormFields } from './TriggerFormFields';
import type { TriggerForm } from './trigger-form.types';
import { DEFAULT_FILE_WATCH_FORM } from './trigger-form.types';
import { triggerForm, triggerFormActions } from './triggers-styles';

const emptyForm: TriggerForm = DEFAULT_FILE_WATCH_FORM;

export const TriggersDashboard: React.FC = () => {
  const { setActivePanel, setSelectedTriggerId } = useWorkspace();
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<TriggerForm>(emptyForm);
  const formRef = useRef<HTMLDivElement>(null);

  const { triggers: triggerData, agencies, isLoading, error, createTrigger } = useTriggersData();

  const resetForm = () => {
    setShowForm(false);
    setForm(emptyForm);
  };

  const handleSubmit = () => {
    if (!form.agencyId) return;
    const onSuccess = () => resetForm();
    if (form.type === 'file-watch') {
      if (!form.folderPath) return;
      createTrigger.mutate(
        {
          type: 'file-watch',
          folderPath: form.folderPath,
          agencyId: form.agencyId,
          isActive: form.isActive,
          watchForAdditions: form.watchForAdditions,
          watchForModifications: form.watchForModifications,
          filePattern: form.filePattern || undefined,
        },
        { onSuccess },
      );
    } else {
      if (!form.cronExpression) return;
      createTrigger.mutate(
        {
          type: 'cron',
          cronExpression: form.cronExpression,
          agencyId: form.agencyId,
          isActive: form.isActive,
          timezone: form.timezone || undefined,
        },
        { onSuccess },
      );
    }
  };

  const getAgencyName = (agencyId: string) => agencies?.find((a) => a.id === agencyId)?.name || agencyId;

  const isSubmitDisabled = () => {
    if (!form.agencyId || createTrigger.isPending) return true;
    if (form.type === 'file-watch') return !form.folderPath;
    return !form.cronExpression;
  };

  const triggerList: TriggerDto[] = triggerData;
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
    <div className="flex h-full flex-1 flex-col">
      <PanelHeader
        title="Triggers"
        subtitle="Configure triggers para disparar agências automaticamente."
        icon="zap"
        onActionClick={() => {
          setShowForm(!showForm);
          if (showForm) resetForm();
        }}
        actionLabel={showForm ? 'Cancelar' : 'Novo Trigger'}
      />
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-6 py-6 md:px-8 md:py-8">
        {showForm && (
          <div ref={formRef} className={triggerForm}>
            <span className="font-display text-lg text-fg">Novo Trigger</span>
            <TriggerFormFields form={form} onChange={(newForm) => setForm(newForm)} agencies={agencies} />
            <div className={triggerFormActions}>
              <Button variant="primary" size="sm" onClick={handleSubmit} disabled={isSubmitDisabled()}>
                Criar
              </Button>
              <Button variant="cancel" size="sm" onClick={resetForm}>
                Cancelar
              </Button>
            </div>
          </div>
        )}

        <FormField placeholder="Buscar trigger..." value={search} onChange={(e) => setSearch(e.target.value)} />

        {isLoading ? (
          <p className="m-0 font-editorial text-sm italic text-fg-muted">Carregando triggers...</p>
        ) : error ? (
          <p className="m-0 font-editorial text-sm italic text-[var(--error)]">Erro: {error.message}</p>
        ) : filtered.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
            <Icon name="zap" size={40} className="text-fg-subtle" />
            <h3 className="m-0 font-display text-xl text-fg">Nenhum trigger configurado.</h3>
            <p className="m-0 font-editorial text-sm italic text-fg-muted">Automatize suas agências com um trigger cron ou de arquivos.</p>
            <Button
              variant="primary"
              size="sm"
              className="accent-glow mt-2"
              onClick={() => {
                setShowForm(true);
              }}
            >
              Novo Trigger
            </Button>
          </div>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {filtered.map((trigger) => (
              <li key={trigger.id} className="border-b border-border last:border-0">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTriggerId(trigger.id);
                    setActivePanel('TRIGGER_DETAIL');
                  }}
                  className="flex w-full flex-col items-start px-0 py-4 text-left transition duration-fast ease-out hover:bg-surface"
                >
                  <div className="flex w-full items-start justify-between gap-3">
                    <span className="font-mono text-sm font-medium text-fg break-all">{getTriggerTitle(trigger)}</span>
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs',
                        trigger.isActive ? 'border-[var(--amber-soft-border)] bg-accent/10 text-accent' : 'border-border bg-fg-muted/5 text-fg-muted',
                      )}
                    >
                      <span className={cn('inline-block h-1.5 w-1.5 rounded-full', trigger.isActive ? 'bg-accent' : 'bg-fg-subtle')} aria-hidden />
                      {trigger.isActive ? 'Ativo' : 'Inativo'}
                    </span>
                  </div>
                  <span className="mt-2 flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                    <span className="text-fg">{trigger.type === 'cron' ? 'Cron' : 'File Watch'}</span>
                    <span className="text-fg-subtle">·</span>
                    <span>Agência: {getAgencyName(trigger.agencyId)}</span>
                    {trigger.type === 'file-watch' && trigger.watchForAdditions && (
                      <>
                        <span className="text-fg-subtle">·</span>
                        <span>Adições</span>
                      </>
                    )}
                    {trigger.type === 'file-watch' && trigger.watchForModifications && (
                      <>
                        <span className="text-fg-subtle">·</span>
                        <span>Modificações</span>
                      </>
                    )}
                    {trigger.type === 'file-watch' && trigger.filePattern && (
                      <>
                        <span className="text-fg-subtle">·</span>
                        <span className="font-mono">{trigger.filePattern}</span>
                      </>
                    )}
                    {trigger.type === 'cron' && trigger.timezone && (
                      <>
                        <span className="text-fg-subtle">·</span>
                        <span>TZ: {trigger.timezone}</span>
                      </>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
