import type React from 'react';
import { useState } from 'react';
import { Badge } from '@/client/lilka/components/atoms/Badge';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Typography } from '@/client/lilka/components/atoms/Typography';
import { Card } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { EmptyState } from '@/client/lilka/components/molecules/EmptyState';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast';
import { useConfirm } from '@/client/lilka/hooks/useConfirm';
import { useFilteredList } from '@/client/lilka/hooks/useFilteredList';
import { trpc } from '@/client/lilka/service';
import { PanelHeader } from '../../molecules/PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import { CommandExecutionModal } from './CommandExecutionModal';
import './CommandsDashboard.css';

export const CommandsDashboard: React.FC = () => {
  const { data: commands, isLoading, error } = trpc.commandRouter.queryCommands.useQuery();
  const { data: agents } = trpc.agentRouter.queryAgents.useQuery();
  const utils = trpc.useUtils();
  const { toast, showError, hideToast } = useToast();
  const { setActivePanel, setSelectedCommandId } = useWorkspace();
  const { confirm, dialogProps } = useConfirm();
  const [executingCommand, setExecutingCommand] = useState<{
    id: string;
    name: string;
    agentId: string;
    inputTemplate?: string;
  } | null>(null);
  const { filtered, search, setSearch } = useFilteredList({
    items: commands,
    searchFields: ['name'],
  });

  const deleteCommand = trpc.commandRouter.deleteCommand.useMutation({
    onSuccess: () => {
      utils.commandRouter.queryCommands.invalidate();
    },
    onError: (error: unknown) => {
      const message = error instanceof Error ? error.message : 'Erro desconhecido';
      showError(`Failed to delete command: ${message}`);
    },
  });

  const getAgentName = (agentId: string) => {
    const agent = agents?.find((a) => a.id === agentId);
    return agent?.name || 'Unknown Agent';
  };

  const handleEdit = (commandId: string) => {
    setSelectedCommandId(commandId);
    setActivePanel('EDIT_COMMAND');
  };

  const handleDelete = async (commandId: string, commandName: string) => {
    const confirmed = await confirm({
      title: 'Excluir Comando',
      message: `Tem certeza que deseja excluir o comando "${commandName}"?`,
      confirmLabel: 'Excluir',
    });
    if (confirmed) deleteCommand.mutate(commandId);
  };

  return (
    <div className="lilka-commands-dashboard">
      <PanelHeader
        title="Comandos"
        icon="terminal"
        onActionClick={() => setActivePanel('CREATE_COMMAND')}
        actionLabel="Novo Comando"
      />
      <div className="commands-content">
        <div className="commands-header-actions">
          <Typography variant="body" color="surface-variant" className="commands-desc">
            Gerencie os comandos disponíveis para seus agentes executarem.
          </Typography>
        </div>

        <FormField
          placeholder="Buscar comando por nome..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="commands-list">
          {isLoading ? (
            <Typography variant="body" color="surface-variant">
              Carregando comandos...
            </Typography>
          ) : error ? (
            <Typography variant="body" color="error">
              Erro ao carregar comandos: {error.message}
            </Typography>
          ) : filtered.length > 0 ? (
            filtered.map((command) => (
              <Card key={command.id} variant="outlined" onClick={() => handleEdit(command.id)}>
                <div className="command-card-header">
                  <Typography variant="title">{command.name}</Typography>
                  <div className="command-card-actions">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        setExecutingCommand({
                          id: command.id,
                          name: command.name,
                          agentId: (command as any).agent?.id ?? '',
                          inputTemplate: (command as { inputTemplate?: string }).inputTemplate,
                        });
                      }}
                    >
                      Executar
                    </Button>
                  </div>
                </div>
                <Typography variant="body" color="surface-variant">
                  {command.description}
                </Typography>
                <div className="command-card-badges">
                  <Badge
                    label={`Agente: ${getAgentName((command.agentId as string) || '')}`}
                    variant="secondary"
                    size="sm"
                  />
                </div>
              </Card>
            ))
          ) : (
            <EmptyState
              icon="terminal"
              title="Nenhum comando encontrado."
              subtitle="Clique em 'Novo Comando' para criar um."
            />
          )}
        </div>
      </div>
      {executingCommand && (
        <CommandExecutionModal
          commandId={executingCommand.id}
          commandName={executingCommand.name}
          agentId={executingCommand.agentId}
          inputTemplate={executingCommand.inputTemplate}
          onClose={() => setExecutingCommand(null)}
        />
      )}
      <ToastRenderer toast={toast} hideToast={hideToast} />
      <ConfirmDialog {...dialogProps} />
    </div>
  );
};
