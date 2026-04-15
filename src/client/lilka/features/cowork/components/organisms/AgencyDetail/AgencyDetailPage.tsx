import type React from 'react';
import { useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { TabItem } from '@/client/lilka/components/molecules/TabItem';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast';
import { Button } from '@/client/lilka/components/ui/button';
import { useConfirm } from '@/client/lilka/hooks/useConfirm';
import { trpc } from '@/client/lilka/service';
import { useAgencyChat } from '../../../hooks/useAgencyChat';
import { DetailPageShell } from '../../DetailPageShell/DetailPageShell';
import { PanelHeader } from '../../PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import { AgencyChat } from './AgencyChat';
import { AgencySettingsBar } from './AgencySettingsBar';
import { KanbanBoard } from './KanbanBoard/KanbanBoard';
import { WorkflowBuilder } from './WorkflowBuilder/WorkflowBuilder';

export const AgencyDetailPage: React.FC = () => {
  const { setActivePanel, selectedAgencyId } = useWorkspace();
  const { toast, showError, hideToast } = useToast();

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'tasks' | 'workflow'>('tasks');

  const utils = trpc.useUtils();

  const {
    data: agency,
    isLoading,
    error,
  } = trpc.agencyRouter.queryAgencyById.useQuery(selectedAgencyId || '', {
    enabled: !!selectedAgencyId,
  });

  const deleteAgency = trpc.agencyRouter.deleteAgency.useMutation({
    onSuccess: () => {
      utils.agencyRouter.queryAgencies.invalidate();
      setActivePanel('AGENCIES_DASHBOARD');
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : 'Erro ao excluir agência';
      showError(message);
    },
  });

  const { confirm, dialogProps } = useConfirm();

  const chat = useAgencyChat({ agencyId: selectedAgencyId || '' });

  const handleDelete = async () => {
    if (!selectedAgencyId) return;
    const confirmed = await confirm({
      title: 'Excluir Agência',
      message: 'Tem certeza que deseja excluir esta agência? Essa ação não pode ser desfeita.',
      confirmLabel: 'Excluir',
    });
    if (confirmed) deleteAgency.mutate(selectedAgencyId);
  };

  if (!selectedAgencyId || isLoading || error || !agency) {
    return (
      <DetailPageShell
        title="Detalhes da Agência"
        icon="network"
        isSelected={!!selectedAgencyId}
        isLoading={isLoading}
        error={error || (!isLoading && !agency)}
        entityName="agência"
        onBack={() => setActivePanel('AGENCIES_DASHBOARD')}
        wrapperClassName="flex flex-1 flex-col h-full bg-transparent"
      >
        <div />
      </DetailPageShell>
    );
  }

  return (
    <div className="flex flex-1 flex-col h-full bg-transparent">
      <PanelHeader
        title={agency.name}
        icon="network"
        onBack={() => setActivePanel('AGENCIES_DASHBOARD')}
      />

      <div className="relative flex flex-1 min-h-0">
        {/* Main content */}
        <div className="flex flex-1 flex-col gap-[var(--spacing-6)] min-w-0 overflow-y-auto p-[var(--spacing-6)]">
          {/* Tab Bar */}
          <div className="flex shrink-0 border-b border-[var(--outline-variant)] -mx-[var(--spacing-6)] mb-0 px-[var(--spacing-6)]">
            <TabItem
              label="Tasks"
              active={activeTab === 'tasks'}
              onClick={() => setActiveTab('tasks')}
            />
            <TabItem
              label="Workflow"
              active={activeTab === 'workflow'}
              onClick={() => setActiveTab('workflow')}
            />
          </div>

          {/* Tab Content */}
          {activeTab === 'tasks' ? (
            <div className="flex flex-1 flex-col min-h-0">
              <KanbanBoard agencyId={selectedAgencyId} />
            </div>
          ) : (
            <>
              <WorkflowBuilder agencyId={selectedAgencyId} agencyName={agency.name} />

              <div className="flex shrink-0 gap-[var(--spacing-3)]">
                <Button variant="primary" onClick={() => setActiveTab('tasks')}>
                  Salvar
                </Button>
                <Button variant="secondary" onClick={() => setIsSettingsOpen(true)}>
                  Gerenciar
                </Button>
              </div>

              {agency.enableDirectChat && (
                <AgencyChat
                  messages={chat.messages}
                  input={chat.input}
                  isExecuting={chat.isExecuting}
                  onInputChange={chat.setInput}
                  onSend={() => chat.sendMessage(chat.input)}
                />
              )}
            </>
          )}
        </div>

        {/* Settings lateral panel */}
        {isSettingsOpen && (
          <aside className="flex w-[360px] shrink-0 flex-col overflow-hidden border-l border-[var(--outline-variant)] bg-[hsl(var(--surface-basis))]">
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--outline-variant)] p-[var(--spacing-4)]">
              <Typography variant="title">Gerenciar Agência</Typography>
              <button
                type="button"
                className="flex cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent p-[var(--spacing-1)] text-[var(--on-surface-variant)] transition-colors hover:bg-[hsl(var(--surface-container-high))]"
                onClick={() => setIsSettingsOpen(false)}
              >
                <Icon name="x" size={16} />
              </button>
            </div>

            <div className="flex flex-1 flex-col gap-[var(--spacing-4)] overflow-y-auto p-[var(--spacing-4)]">
              <AgencySettingsBar agency={agency} agencyId={selectedAgencyId} />

              {/* Danger Zone */}
              <div className="overflow-hidden rounded-md border border-[color-mix(in_srgb,var(--error)_30%,transparent)]">
                <Typography
                  variant="label"
                  className="block bg-[color-mix(in_srgb,var(--error)_10%,transparent)] px-[var(--spacing-3)] py-[var(--spacing-2)] text-xs font-semibold tracking-wide text-[var(--error)]"
                >
                  Zona de Perigo
                </Typography>
                <div className="flex items-center justify-between gap-[var(--spacing-3)] p-[var(--spacing-3)]">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <Typography variant="body">Excluir esta agência</Typography>
                    <Typography variant="label" color="surface-variant">
                      Esta ação é permanente e não pode ser desfeita. Todos os steps e configurações
                      serão removidos.
                    </Typography>
                  </div>
                  <Button variant="danger" size="sm" onClick={handleDelete}>
                    Excluir Agência
                  </Button>
                </div>
              </div>
            </div>
          </aside>
        )}
      </div>

      <ToastRenderer toast={toast} hideToast={hideToast} />
      <ConfirmDialog {...dialogProps} />
    </div>
  );
};
