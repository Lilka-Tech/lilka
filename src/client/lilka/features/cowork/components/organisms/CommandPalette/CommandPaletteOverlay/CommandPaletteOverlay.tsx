import { CommandInputMolecule } from '@client/lilka/features/cowork/components/molecules/CommandInput/CommandInputMolecule';
import { FileItem } from '@client/lilka/features/cowork/components/molecules/FileItem/FileItem';
import { useWorkspace } from '@client/lilka/features/cowork/components/pages/Workspace/WorkspaceContext';
import type React from 'react';
import { useMemo, useState } from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { trpc } from '@/client/lilka/service';
import './CommandPaletteOverlay.css';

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
    <div className="lilka-cmd-overlay" onClick={onClose}>
      <div className="cmd-palette-container" onClick={(e) => e.stopPropagation()}>
        <CommandInputMolecule
          value={cmd}
          onChange={(e) => setCmd(e.target.value)}
          placeholder="What do you want to create or find?"
          autoFocus
          onEnter={onClose}
        />

        {search && (
          <div className="cmd-results">
            {!hasResults && (
              <Typography variant="label" className="results-label">
                Nenhum resultado
              </Typography>
            )}

            {filteredAgents.length > 0 && (
              <>
                <Typography variant="label" className="results-label">
                  Agentes
                </Typography>
                <div className="results-list">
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
                <Typography variant="label" className="results-label">
                  Agências
                </Typography>
                <div className="results-list">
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
                <Typography variant="label" className="results-label">
                  Comandos
                </Typography>
                <div className="results-list">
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
