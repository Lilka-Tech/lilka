import type React from 'react';
import { useState } from 'react';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast';
import { Button } from '@/client/lilka/components/ui/button';
import { Icon } from '@/client/lilka/components/ui/icon';
import { useCommandsData } from '@/client/lilka/features/cowork/hooks/useCommandsData';
import { useConfirm } from '@/client/lilka/hooks/useConfirm';
import { useFilteredList } from '@/client/lilka/hooks/useFilteredList';
import { PanelHeader } from '../../PanelHeader/PanelHeader';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import { CommandExecutionModal } from './CommandExecutionModal';

export const CommandsDashboard: React.FC = () => {
  const { commands, agents, isLoading, error, deleteCommand } = useCommandsData();
  const { toast, hideToast } = useToast();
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

  const getAgentName = (agentId: string) => {
    const agent = agents?.find((a) => a.id === agentId);
    return agent?.name || 'Unknown Agent';
  };

  const handleEdit = (commandId: string) => {
    setSelectedCommandId(commandId);
    setActivePanel('EDIT_COMMAND');
  };

  const _handleDelete = async (commandId: string, commandName: string) => {
    const confirmed = await confirm({
      title: 'Excluir Comando',
      message: `Tem certeza que deseja excluir o comando "${commandName}"?`,
      confirmLabel: 'Excluir',
    });
    if (confirmed) deleteCommand.mutate(commandId);
  };

  return (
    <div className="flex h-full flex-1 flex-col">
      <PanelHeader
        title="Comandos"
        subtitle="Comandos disponíveis para seus agentes executarem."
        icon="terminal"
        onActionClick={() => setActivePanel('CREATE_COMMAND')}
        actionLabel="Novo Comando"
      />
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-6 py-6 md:px-8 md:py-8">
        <FormField placeholder="Buscar comando por nome..." value={search} onChange={(e) => setSearch(e.target.value)} />

        {isLoading ? (
          <p className="m-0 font-editorial text-sm italic text-fg-muted">Carregando comandos...</p>
        ) : error ? (
          <p className="m-0 font-editorial text-sm italic text-[var(--error)]">Erro ao carregar comandos: {error.message}</p>
        ) : filtered.length > 0 ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {filtered.map((command) => (
              <li key={command.id} className="border-b border-border last:border-0">
                <div className="group flex items-start justify-between gap-4 px-0 py-4 transition duration-fast ease-out hover:bg-surface">
                  <button type="button" onClick={() => handleEdit(command.id)} className="flex min-w-0 flex-1 flex-col items-start text-left">
                    <span className="font-semibold text-fg">{command.name}</span>
                    {command.description && <span className="mt-1 text-sm leading-[1.55] text-fg-muted">{command.description}</span>}
                    <span className="mt-2 flex items-center gap-2 text-xs text-fg-subtle">
                      <span>Agente</span>
                      <span className="text-fg-subtle">·</span>
                      <span className="text-fg-muted">{getAgentName((command.agentId as string) || '')}</span>
                    </span>
                  </button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      setExecutingCommand({
                        id: command.id,
                        name: command.name,
                        agentId: command.agentId ?? '',
                        inputTemplate: command.inputTemplate ?? undefined,
                      });
                    }}
                  >
                    Executar
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
            <Icon name="terminal" size={40} className="text-fg-subtle" />
            <h3 className="m-0 font-display text-xl text-fg">Nenhum comando encontrado.</h3>
            <p className="m-0 font-editorial text-sm italic text-fg-muted">Crie um comando para orquestrar ações repetíveis.</p>
            <Button variant="primary" size="sm" onClick={() => setActivePanel('CREATE_COMMAND')} className="accent-glow mt-2">
              Novo Comando
            </Button>
          </div>
        )}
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
