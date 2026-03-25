import type React from 'react';
import { useState } from 'react';
import { useAgencyExecution, useChat } from '../../../hooks/useAgencyExecution';
import { trpc } from '../../../service';
import { Button } from '../../atoms/Button/Button';
import { Icon } from '../../atoms/Icon/Icon';
import { Typography } from '../../atoms/Typography/Typography';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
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
    if (confirm('Tem certeza que deseja excluir esta agência?')) {
      deleteAgency.mutate(selectedAgencyId);
    }
  };

  if (!selectedAgencyId) {
    return (
      <div className="lilka-agency-detail-page">
        <PanelHeader
          title="Detalhes da Agência"
          icon="folder"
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
          icon="folder"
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
          icon="folder"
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
        icon="folder"
        onBack={() => setActivePanel('AGENCIES_DASHBOARD')}
      />
      <div className="agency-detail-content">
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

        <details className="agency-settings-collapsible">
          <summary className="agency-settings-summary">
            <Icon name="gear" size={16} />
            <span>Gerenciar Agência</span>
          </summary>
          <div className="agency-settings-collapsible__content">
            <AgencySettingsBar agency={agency} agencyId={selectedAgencyId} />
            <div className="agency-actions">
              <Button variant="ghost" onClick={handleDelete} style={{ color: 'var(--error)' }}>
                Excluir Agência
              </Button>
            </div>
          </div>
        </details>
      </div>
      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
    </div>
  );
};
