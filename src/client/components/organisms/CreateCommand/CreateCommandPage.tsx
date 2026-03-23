import type React from 'react';
import { trpc } from '../../../service';
import { Button } from '../../atoms/Button/Button';
import { FormField } from '../../molecules/FormField/FormField';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { Toast, useToast } from '../../molecules/Toast/Toast';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import './CreateCommandPage.css';

export const CreateCommandPage: React.FC = () => {
  const { setActivePanel } = useWorkspace();
  const { toast, showError, hideToast } = useToast();
  const utils = trpc.useUtils();
  const { data: agents } = trpc.agentRouter.queryAgents.useQuery();

  const editingId =
    typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('editCommandId') : null;
  const { data: existingCommand } = trpc.commandRouter.queryCommandById.useQuery(editingId || '', {
    enabled: !!editingId,
  });

  const createCommand = trpc.commandRouter.createCommand.useMutation({
    onSuccess: () => {
      utils.commandRouter.queryCommands.invalidate();
      sessionStorage.removeItem('editCommandId');
      setActivePanel('COMMANDS_DASHBOARD');
    },
    onError: (err) => showError(err.message),
  });

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    createCommand.mutate({
      name: form.get('name') as string,
      description: form.get('description') as string,
      agentId: form.get('agentId') as string,
      inputTemplate: (form.get('inputTemplate') as string) || undefined,
    });
  };

  return (
    <div className="lilka-create-command-page">
      <PanelHeader
        title={editingId ? 'Editar Comando' : 'Novo Comando'}
        icon="code"
        onBack={() => {
          sessionStorage.removeItem('editCommandId');
          setActivePanel('COMMANDS_DASHBOARD');
        }}
      />
      <div className="create-command-content">
        <form onSubmit={handleSubmit} className="command-form">
          <FormField
            label="Nome"
            name="name"
            placeholder="Nome do comando"
            defaultValue={existingCommand?.name || ''}
          />
          <FormField
            label="Descrição"
            name="description"
            placeholder="Descrição do comando"
            defaultValue={existingCommand?.description || ''}
          />
          <div className="lilka-form-field field-full">
            <label className="lilka-label" htmlFor="agentId">
              Agente
            </label>
            <select
              id="agentId"
              name="agentId"
              className="lilka-input"
              defaultValue={existingCommand?.agentId || ''}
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
            name="inputTemplate"
            placeholder="Template para o input do comando"
            defaultValue={(existingCommand as { inputTemplate?: string })?.inputTemplate || ''}
          />
          <div className="command-form-actions">
            <Button
              variant="secondary"
              type="button"
              onClick={() => setActivePanel('COMMANDS_DASHBOARD')}
            >
              Cancelar
            </Button>
            <Button variant="primary" type="submit" disabled={createCommand.isPending}>
              {createCommand.isPending ? 'Salvando...' : 'Salvar'}
            </Button>
          </div>
        </form>
      </div>
      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
    </div>
  );
};
