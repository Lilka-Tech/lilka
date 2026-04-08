import type React from 'react';
import { useState } from 'react';
import { useAgencyChat } from '../../../hooks/useAgencyChat';
import { useConfirm } from '@/client/shared/hooks/useConfirm';
import { trpc } from '@/client/shared/service';
import { Button } from '@/client/shared/components/atoms/Button';
import { Icon } from '@/client/shared/components/atoms/Icon';
import { Typography } from '@/client/shared/components/atoms/Typography';
import { ConfirmDialog } from '@/client/shared/components/molecules/ConfirmDialog';
import { DetailPageShell } from '../../molecules/DetailPageShell/DetailPageShell';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { TabItem } from '../../molecules/TabItem/TabItem';
import { ToastRenderer, useToast } from '@/client/shared/components/molecules/Toast';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import { AgencyChat } from './AgencyChat';
import { AgencySettingsBar } from './AgencySettingsBar';
import { WorkflowBuilder } from './WorkflowBuilder/WorkflowBuilder';
import { KanbanBoard } from './KanbanBoard/KanbanBoard';
import './AgencyDetail.css';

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
        wrapperClassName="lilka-agency-detail-page"
      >
        <div />
      </DetailPageShell>
    );
  }

  return (
    <div className="lilka-agency-detail-page">
      <PanelHeader
        title={agency.name}
        icon="network"
        onBack={() => setActivePanel('AGENCIES_DASHBOARD')}
      />

      <div className="agency-detail-body">
        {/* Main content */}
        <div className="agency-detail-content">
          {/* Tab Bar */}
          <div className="agency-tab-bar">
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
            <div className="agency-tab-content">
              <KanbanBoard agencyId={selectedAgencyId} />
            </div>
          ) : (
            <>
              <WorkflowBuilder agencyId={selectedAgencyId} agencyName={agency.name} />

              <div className="agency-workflow-actions">
                <Button
                  variant="primary"
                  onClick={() => setActiveTab('tasks')}
                >
                  Salvar
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => setIsSettingsOpen(true)}
                >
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
          <aside className="agency-settings-panel">
            <div className="agency-settings-panel__header">
              <Typography variant="title">Gerenciar Agência</Typography>
              <button
                type="button"
                className="agency-settings-panel__close"
                onClick={() => setIsSettingsOpen(false)}
              >
                <Icon name="x" size={16} />
              </button>
            </div>

            <div className="agency-settings-panel__content">
              <AgencySettingsBar agency={agency} agencyId={selectedAgencyId} />

              {/* Danger Zone */}
              <div className="agency-danger-zone">
                <Typography variant="label" className="agency-danger-zone__title">
                  Zona de Perigo
                </Typography>
                <div className="agency-danger-zone__content">
                  <div className="agency-danger-zone__info">
                    <Typography variant="body">Excluir esta agência</Typography>
                    <Typography variant="label" color="surface-variant">
                      Esta ação é permanente e não pode ser desfeita. Todos os steps e configurações
                      serão removidos.
                    </Typography>
                  </div>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={handleDelete}
                  >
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
