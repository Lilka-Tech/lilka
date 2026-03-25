import type React from 'react';
import { useState } from 'react';
import { trpc } from '../../../service';
import { Badge } from '../../atoms/Badge/Badge';
import { Button } from '../../atoms/Button/Button';
import { Icon } from '../../atoms/Icon/Icon';
import { Typography } from '../../atoms/Typography/Typography';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { Toast, useToast } from '../../molecules/Toast/Toast';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import { CommandExecutionModal } from './CommandExecutionModal';
import './CommandsDashboard.css';

export const CommandsDashboard: React.FC = () => {
  const { data: commands, isLoading, error } = trpc.commandRouter.queryCommands.useQuery();
  const { data: agents } = trpc.agentRouter.queryAgents.useQuery();
  const utils = trpc.useUtils();
  const { toast, showError, hideToast } = useToast();
  const { setActivePanel } = useWorkspace();
  const [executingCommand, setExecutingCommand] = useState<{
    id: string;
    name: string;
    inputTemplate?: string;
  } | null>(null);

  const deleteCommand = trpc.commandRouter.deleteCommand.useMutation({
    onSuccess: () => {
      utils.commandRouter.queryCommands.invalidate();
    },
    onError: (error: unknown) => {
      console.error('Failed to delete command:', error);
      const message = error instanceof Error ? error.message : 'Erro desconhecido';
      showError(`Failed to delete command: ${message}`);
    },
  });

  const getAgentName = (agentId: string) => {
    const agent = agents?.find((a) => a.id === agentId);
    return agent?.name || 'Unknown Agent';
  };

  const handleEdit = (commandId: string) => {
    sessionStorage.setItem('editCommandId', commandId);
    setActivePanel('EDIT_COMMAND');
  };

  const handleDelete = (commandId: string, commandName: string) => {
    if (confirm(`Are you sure you want to delete command "${commandName}"?`)) {
      deleteCommand.mutate(commandId);
    }
  };

  return (
    <div className="lilka-commands-dashboard">
      <PanelHeader title="Comandos" icon="folder" />
      <div className="commands-content">
        <div className="commands-header-actions">
          <Typography variant="body" color="surface-variant" className="commands-desc">
            Gerencie os comandos disponíveis para seus agentes executarem.
          </Typography>
          <Button variant="primary" onClick={() => setActivePanel('CREATE_COMMAND')}>
            Novo Comando
          </Button>
        </div>

        <div className="commands-list">
          {isLoading ? (
            <div className="command-card-empty">
              <Typography variant="body" color="surface-variant">
                Carregando comandos...
              </Typography>
            </div>
          ) : error ? (
            <div className="command-card-empty">
              <Typography variant="body" color="error">
                Erro ao carregar comandos: {error.message}
              </Typography>
            </div>
          ) : commands && commands.length > 0 ? (
            commands.map((command) => (
              <div key={command.id} className="command-card">
                <div className="command-card-header">
                  <div className="command-card-title">
                    <Icon name="code" size={16} />
                    <Typography variant="title">{command.name}</Typography>
                  </div>
                  <div className="command-card-actions">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() =>
                        setExecutingCommand({
                          id: command.id,
                          name: command.name,
                          inputTemplate: (command as { inputTemplate?: string }).inputTemplate,
                        })
                      }
                    >
                      Executar
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => handleEdit(command.id)}>
                      Editar
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDelete(command.id, command.name)}
                    >
                      Excluir
                    </Button>
                  </div>
                </div>
                <Typography variant="body" color="surface-variant">
                  {command.description}
                </Typography>
                <div className="command-card-footer">
                  <Badge label={`Agente: ${getAgentName(command.agentId)}`} variant="secondary" />
                  {(command as { inputTemplate?: string }).inputTemplate && (
                    <Badge
                      label={`Template: ${
                        ((command as { inputTemplate?: string }).inputTemplate?.length ?? 0) > 20
                          ? `${(command as { inputTemplate?: string }).inputTemplate?.substring(0, 20)}...`
                          : (command as { inputTemplate?: string }).inputTemplate
                      }`}
                      variant="outline"
                    />
                  )}
                </div>
              </div>
            ))
          ) : (
            <div className="command-card-empty">
              <Typography variant="body" color="surface-variant">
                Nenhum comando encontrado. Clique em "Novo Comando" para criar um.
              </Typography>
            </div>
          )}
        </div>
      </div>
      {executingCommand && (
        <CommandExecutionModal
          commandId={executingCommand.id}
          commandName={executingCommand.name}
          inputTemplate={executingCommand.inputTemplate}
          onClose={() => setExecutingCommand(null)}
        />
      )}
      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
    </div>
  );
};
