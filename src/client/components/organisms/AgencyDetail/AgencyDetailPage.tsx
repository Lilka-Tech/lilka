import type React from 'react';
import { useState } from 'react';
import { useAgencyExecution, useChat } from '../../../hooks/useAgencyExecution';
import { trpc } from '../../../service';
import { Button } from '../../atoms/Button/Button';
import { Icon } from '../../atoms/Icon/Icon';
import { Typography } from '../../atoms/Typography/Typography';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { TabItem } from '../../molecules/TabItem/TabItem';
import { Toast, useToast } from '../../molecules/Toast/Toast';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import { AgencyChat } from './AgencyChat';
import { AgencySettingsBar } from './AgencySettingsBar';
import { ExecutionPanel } from './ExecutionPanel';
import { WorkflowBuilder } from './WorkflowBuilder/WorkflowBuilder';
import './AgencyDetail.css';

export const AgencyDetailPage: React.FC = () => {
  const { setActivePanel, selectedAgencyId } = useWorkspace();
  const { toast, showError, hideToast } = useToast();

  const [executionInput, setExecutionInput] = useState('');
  const [executionOutput, setExecutionOutput] = useState('');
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

  const chat = useChat({ agencyId: selectedAgencyId || '' });

  const execution = useAgencyExecution({
    agencyId: selectedAgencyId || '',
    onChunk: (chunk) => setExecutionOutput((prev) => prev + chunk),
    onError: (err) => setExecutionOutput(`Erro: ${err.message}`),
  });

  const handleDelete = () => {
    if (!selectedAgencyId) return;
    if (confirm('Tem certeza que deseja excluir esta agência? Essa ação não pode ser desfeita.')) {
      deleteAgency.mutate(selectedAgencyId);
    }
  };

  if (!selectedAgencyId) {
    return (
      <div className="lilka-agency-detail-page">
        <PanelHeader
          title="Detalhes da Agência"
          icon="network"
          onBack={() => setActivePanel('AGENCIES_DASHBOARD')}
        />
        <div className="agency-detail-content">
          <Typography variant="body" color="surface-variant">
            Selecione uma agência para ver os detalhes.
          </Typography>
        </div>
        {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="lilka-agency-detail-page">
        <PanelHeader
          title="Detalhes da Agência"
          icon="network"
          onBack={() => setActivePanel('AGENCIES_DASHBOARD')}
        />
        <div className="agency-detail-content">
          <Typography variant="body" color="surface-variant">
            Carregando...
          </Typography>
        </div>
      </div>
    );
  }

  if (error || !agency) {
    return (
      <div className="lilka-agency-detail-page">
        <PanelHeader
          title="Detalhes da Agência"
          icon="network"
          onBack={() => setActivePanel('AGENCIES_DASHBOARD')}
        />
        <div className="agency-detail-content">
          <Typography variant="body" color="error">
            Erro ao carregar agência: {error?.message || 'Agência não encontrada'}
          </Typography>
          <Button variant="primary" onClick={() => setActivePanel('AGENCIES_DASHBOARD')}>
            Voltar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="lilka-agency-detail-page">
      <PanelHeader
        title={agency.name}
        icon="network"
        onBack={() => setActivePanel('AGENCIES_DASHBOARD')}
        onActionClick={() => setIsSettingsOpen((v) => !v)}
        actionLabel={isSettingsOpen ? 'Fechar' : 'Gerenciar'}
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
              {/* KanbanBoard will be wired in Task 10 */}
              <Typography variant="body" color="surface-variant">
                Kanban board placeholder
              </Typography>
            </div>
          ) : (
            <>
              <WorkflowBuilder agencyId={selectedAgencyId} agencyName={agency.name} />

              {agency.enableDirectChat && (
                <AgencyChat
                  messages={chat.messages}
                  input={chat.input}
                  isExecuting={chat.isExecuting}
                  onInputChange={chat.setInput}
                  onSend={() => chat.sendMessage(chat.input)}
                />
              )}

              <ExecutionPanel
                input={executionInput}
                output={executionOutput}
                isExecuting={execution.isExecuting}
                onInputChange={setExecutionInput}
                onExecute={() => execution.execute(executionInput)}
              />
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

      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
    </div>
  );
};
