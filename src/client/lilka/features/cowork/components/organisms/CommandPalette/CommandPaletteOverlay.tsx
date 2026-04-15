import type React from 'react';
import { useMemo, useState } from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { trpc } from '@/client/lilka/service';
import { CommandInputMolecule } from '../../CommandInput/CommandInputMolecule';
import { FileItem } from '../../FileItem/FileItem';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';

export interface CommandPaletteOverlayProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CommandPaletteOverlay: React.FC<CommandPaletteOverlayProps> = ({
  isOpen,
  onClose,
}) => {
  const [cmd, setCmd] = useState('');
  const { setActivePanel, setSelectedAgentId, setSelectedAgencyId } = useWorkspace();

  const { data: agents } = trpc.agentRouter.queryAgents.useQuery(undefined, { enabled: isOpen });
  const { data: agencies } = trpc.agencyRouter.queryAgencies.useQuery(undefined, {
    enabled: isOpen,
  });
  const { data: commands } = trpc.commandRouter.queryCommands.useQuery(undefined, {
    enabled: isOpen,
  });

  const search = cmd.trim().toLowerCase();

  const filteredAgents = useMemo(
    () => (agents ?? []).filter((a) => a.name.toLowerCase().includes(search)),
    [agents, search],
  );

  const filteredAgencies = useMemo(
    () => (agencies ?? []).filter((a) => a.name.toLowerCase().includes(search)),
    [agencies, search],
  );

  const filteredCommands = useMemo(
    () => (commands ?? []).filter((c) => c.name.toLowerCase().includes(search)),
    [commands, search],
  );

  const hasResults =
    filteredAgents.length > 0 || filteredAgencies.length > 0 || filteredCommands.length > 0;

  const handleAgentClick = (id: string) => {
    setSelectedAgentId(id);
    setActivePanel('AGENT_DETAIL');
    onClose();
  };

  const handleAgencyClick = (id: string) => {
    setSelectedAgencyId(id);
    setActivePanel('AGENCY_DETAIL');
    onClose();
  };

  const handleCommandClick = () => {
    setActivePanel('COMMANDS_DASHBOARD');
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-start justify-center bg-[rgba(12,14,16,0.6)] pt-[15vh] backdrop-blur-lg"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[640px] animate-slide-down overflow-hidden rounded-lg border border-[var(--outline-variant)] bg-[hsl(var(--surface-container))] shadow-[0_24px_64px_rgba(0,0,0,0.6)]"
        onClick={(e) => e.stopPropagation()}
      >
        <CommandInputMolecule
          value={cmd}
          onChange={(e) => setCmd(e.target.value)}
          placeholder="What do you want to create or find?"
          autoFocus
          onEnter={onClose}
        />

        {search && (
          <div className="border-t border-[var(--outline-variant)] bg-[hsl(var(--surface-container-low))] py-[var(--spacing-4)]">
            {!hasResults && (
              <Typography variant="label" className="mb-[var(--spacing-2)] px-[var(--spacing-6)] text-[var(--on-surface-variant)]">
                Nenhum resultado
              </Typography>
            )}

            {filteredAgents.length > 0 && (
              <>
                <Typography variant="label" className="mb-[var(--spacing-2)] px-[var(--spacing-6)] text-[var(--on-surface-variant)]">
                  Agentes
                </Typography>
                <div className="flex flex-col px-[var(--spacing-4)]">
                  {filteredAgents.map((agent) => (
                    <FileItem
                      key={agent.id}
                      name={agent.name}
                      type="file"
                      onClick={() => handleAgentClick(agent.id)}
                    />
                  ))}
                </div>
              </>
            )}

            {filteredAgencies.length > 0 && (
              <>
                <Typography variant="label" className="mb-[var(--spacing-2)] px-[var(--spacing-6)] text-[var(--on-surface-variant)]">
                  Agências
                </Typography>
                <div className="flex flex-col px-[var(--spacing-4)]">
                  {filteredAgencies.map((agency) => (
                    <FileItem
                      key={agency.id}
                      name={agency.name}
                      type="folder"
                      onClick={() => handleAgencyClick(agency.id)}
                    />
                  ))}
                </div>
              </>
            )}

            {filteredCommands.length > 0 && (
              <>
                <Typography variant="label" className="mb-[var(--spacing-2)] px-[var(--spacing-6)] text-[var(--on-surface-variant)]">
                  Comandos
                </Typography>
                <div className="flex flex-col px-[var(--spacing-4)]">
                  {filteredCommands.map((command) => (
                    <FileItem
                      key={command.id}
                      name={command.name}
                      type="file"
                      onClick={handleCommandClick}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
