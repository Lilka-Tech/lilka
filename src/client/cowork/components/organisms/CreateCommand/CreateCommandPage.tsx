import type React from 'react';
import { useEffect, useState } from 'react';
import { trpc } from '@/client/shared/service';
import { Button } from '@/client/shared/components/atoms/Button';
import { FormField } from '@/client/shared/components/molecules/FormField';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { ToastRenderer, useToast } from '@/client/shared/components/molecules/Toast';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import './CreateCommandPage.css';

export const CreateCommandPage: React.FC = () => {
  const { setActivePanel, selectedCommandId, setSelectedCommandId } = useWorkspace();
  const { toast, showError, hideToast } = useToast();
  const utils = trpc.useUtils();
  const { data: agents } = trpc.agentRouter.queryAgents.useQuery();

  const editingId = selectedCommandId;
  const { data: existingCommand } = trpc.commandRouter.queryCommandById.useQuery(editingId || '', {
    enabled: !!editingId,
  });

  const [form, setForm] = useState({
    name: '',
    description: '',
    agentId: '',
    inputTemplate: '',
  });

  // Populate form when editing data arrives
  useEffect(() => {
    if (existingCommand) {
      setForm({
        name: existingCommand.name || '',
        description: existingCommand.description || '',
        agentId: (existingCommand.agentId as string) || '',
        inputTemplate: (existingCommand as { inputTemplate?: string | null }).inputTemplate || '',
      });
    }
  }, [existingCommand]);

  const createCommand = trpc.commandRouter.createCommand.useMutation({
    onSuccess: () => {
      utils.commandRouter.queryCommands.invalidate();
      setSelectedCommandId(null);
      setActivePanel('COMMANDS_DASHBOARD');
    },
    onError: (err) => showError(err.message),
  });

  const updateCommand = trpc.commandRouter.updateCommand.useMutation({
    onSuccess: () => {
      utils.commandRouter.queryCommands.invalidate();
      setSelectedCommandId(null);
      setActivePanel('COMMANDS_DASHBOARD');
    },
    onError: (err) => showError(err.message),
  });

  const handleBack = () => {
    setSelectedCommandId(null);
    setActivePanel('COMMANDS_DASHBOARD');
  };

  const handleSubmit = () => {
    if (!form.name || !form.description || !form.agentId) {
      showError('Preencha nome, descrição e selecione um agente.');
      return;
    }

    if (editingId) {
      updateCommand.mutate({
        id: editingId,
        name: form.name,
        description: form.description,
        agentId: form.agentId,
        inputTemplate: form.inputTemplate || undefined,
      });
    } else {
      createCommand.mutate({
        name: form.name,
        description: form.description,
        agentId: form.agentId,
        inputTemplate: form.inputTemplate || undefined,
      });
    }
  };

  const isPending = createCommand.isPending || updateCommand.isPending;

  return (
    <div className="lilka-create-command-page">
      <PanelHeader
        title={editingId ? 'Editar Comando' : 'Novo Comando'}
        icon="terminal"
        onBack={handleBack}
      />
      <div className="create-command-content">
        <div className="command-form">
          <FormField
            label="Nome"
            id="name"
            placeholder="Nome do comando"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          />
          <FormField
            label="Descrição"
            id="description"
            placeholder="O que este comando faz"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />
          <div className="lilka-form-field field-full">
            <label className="lilka-label" htmlFor="agentId">
              Agente que executa
            </label>
            <select
              id="agentId"
              className="lilka-input"
              value={form.agentId}
              onChange={(e) => setForm((f) => ({ ...f, agentId: e.target.value }))}
            >
              <option value="">Selecione um agente</option>
              {agents?.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
          </div>
          <FormField
            label="Template de Input (opcional)"
            id="inputTemplate"
            placeholder="Template para o input do comando"
            value={form.inputTemplate}
            onChange={(e) => setForm((f) => ({ ...f, inputTemplate: e.target.value }))}
          />
          <div className="command-form-actions">
            <Button variant="cancel" type="button" onClick={handleBack}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={handleSubmit} disabled={isPending}>
              {isPending ? 'Salvando...' : editingId ? 'Salvar Alterações' : 'Criar Comando'}
            </Button>
          </div>
        </div>
      </div>
      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
};
