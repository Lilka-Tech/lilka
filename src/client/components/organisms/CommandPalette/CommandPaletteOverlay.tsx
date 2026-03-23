import type React from 'react';
import { useState } from 'react';
import { Typography } from '../../atoms/Typography/Typography';
import { CommandInputMolecule } from '../../molecules/CommandInput/CommandInputMolecule';
import { FileItem } from '../../molecules/FileItem/FileItem';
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

        {cmd && (
          <div className="cmd-results">
            <Typography variant="label" className="results-label">
              Suggestions
            </Typography>
            <div className="results-list">
              <FileItem name={`Ask Agent: "${cmd}"`} type="file" active />
              <FileItem name={`Create agent for "${cmd}"`} type="folder" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
