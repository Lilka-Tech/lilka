import type React from 'react';
import { useEffect, useState } from 'react';
import { useAgencyExecution, useChat } from '../../../hooks/useAgencyExecution';
import { trpc } from '../../../service';
import { Button } from '../../atoms/Button/Button';
import { Typography } from '../../atoms/Typography/Typography';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { Toast, useToast } from '../../molecules/Toast/Toast';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import { AgencyChat } from './AgencyChat';
import { AgencyForm } from './AgencyForm';
import { AgencyInfo } from './AgencyInfo';
import { ExecutionPanel } from './ExecutionPanel';
import './AgencyDetail.css';

interface EditForm {
  name: string;
  description: string;
  outputPath: string;
  parentAgencyId: string;
  triggerFolder: string;
  enableDirectChat: boolean;
}

const initialForm: EditForm = {
  name: '',
  description: '',
  outputPath: '',
  parentAgencyId: '',
  triggerFolder: '',
  enableDirectChat: false,
};

export const AgencyDetailPage: React.FC = () => {
  const { setActivePanel, selectedAgencyId } = useWorkspace();
  const utils = trpc.useUtils();
  const { toast, showError, hideToast } = useToast();

  const [isEditing, setIsEditing] = useState(false);
  const [executionInput, setExecutionInput] = useState('');
  const [executionOutput, setExecutionOutput] = useState('');
  const [editForm, setEditForm] = useState<EditForm>(initialForm);

  const { data: allAgencies } = trpc.agencyRouter.queryAgencies.useQuery();

  const {
    data: agency,
    isLoading,
    error,
  } = trpc.agencyRouter.queryAgencyById.useQuery(selectedAgencyId || '', {
    enabled: !!selectedAgencyId,
  });

  const updateAgency = trpc.agencyRouter.updateAgency.useMutation({
    onSuccess: () => {
      utils.agencyRouter.queryAgencies.invalidate();
      if (selectedAgencyId) {
        utils.agencyRouter.queryAgencyById.invalidate();
      }
      setIsEditing(false);
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : 'Failed to update agency';
      showError(`Failed to update agency: ${message}`);
    },
  });

  const deleteAgency = trpc.agencyRouter.deleteAgency.useMutation({
    onSuccess: () => {
      utils.agencyRouter.queryAgencies.invalidate();
      setActivePanel('AGENCIES_DASHBOARD');
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : 'Failed to delete agency';
      showError(`Failed to delete agency: ${message}`);
    },
  });

  const chat = useChat({ agencyId: selectedAgencyId || '' });

  const execution = useAgencyExecution({
    agencyId: selectedAgencyId || '',
    onChunk: (chunk) => setExecutionOutput((prev) => prev + chunk),
    onError: (err) => setExecutionOutput(`Erro: ${err.message}`),
  });

  useEffect(() => {
    if (agency) {
      setEditForm({
        name: agency.name,
        description: agency.description,
        outputPath: agency.outputPath,
        parentAgencyId: agency.parentAgency?.id || '',
        triggerFolder: agency.triggerFolder || '',
        enableDirectChat: agency.enableDirectChat || false,
      });
    }
  }, [agency]);

  const handleEdit = () => {
    if (!selectedAgencyId) return;
    updateAgency.mutate({
      id: selectedAgencyId,
      ...editForm,
      parentAgencyId: editForm.parentAgencyId || undefined,
      triggerFolder: editForm.triggerFolder || undefined,
    });
  };

  const handleDelete = () => {
    if (!selectedAgencyId) return;
    if (confirm('Tem certeza que deseja excluir esta agência?')) {
      deleteAgency.mutate(selectedAgencyId);
    }
  };

  const handleFormChange = (field: keyof EditForm, value: string | boolean) => {
    setEditForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleChatKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      chat.sendMessage(chat.input);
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
          <Button variant="primary" onClick={() => setActivePanel('AGENCIES_DASHBOARD')}>
            Voltar para Agências
          </Button>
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
            Voltar para Agências
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="lilka-agency-detail-page">
      <PanelHeader
        title={isEditing ? 'Editar Agência' : agency.name}
        icon="folder"
        onBack={() => (isEditing ? setIsEditing(false) : setActivePanel('AGENCIES_DASHBOARD'))}
      />
      <div className="agency-detail-content">
        {isEditing ? (
          <AgencyForm
            data={editForm}
            isEditing={isEditing}
            onChange={handleFormChange}
            onSave={handleEdit}
            onCancel={() => setIsEditing(false)}
            isSaving={updateAgency.isPending}
            parentAgencies={allAgencies?.filter((a) => a.id !== selectedAgencyId)}
          />
        ) : (
          <>
            <AgencyInfo
              name={agency.name}
              description={agency.description}
              outputPath={agency.outputPath}
              triggerFolder={agency.triggerFolder}
              enableDirectChat={agency.enableDirectChat}
              parentAgency={agency.parentAgency}
              childAgencies={agency.childAgencies}
              steps={agency.steps}
            />

            {agency.enableDirectChat && (
              <AgencyChat
                messages={chat.messages}
                input={chat.input}
                isExecuting={chat.isExecuting}
                onInputChange={chat.setInput}
                onSend={() => chat.sendMessage(chat.input)}
                onKeyPress={handleChatKeyPress}
              />
            )}

            <ExecutionPanel
              input={executionInput}
              output={executionOutput}
              isExecuting={execution.isExecuting}
              onInputChange={setExecutionInput}
              onExecute={() => execution.execute(executionInput)}
            />

            <div className="agency-actions">
              <Button variant="secondary" onClick={() => setIsEditing(true)}>
                Editar
              </Button>
              <Button variant="ghost" onClick={handleDelete} style={{ color: 'var(--error)' }}>
                Excluir
              </Button>
            </div>
          </>
        )}
      </div>
      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
    </div>
  );
};
