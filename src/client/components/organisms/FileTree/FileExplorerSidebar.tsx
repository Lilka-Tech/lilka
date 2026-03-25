import type React from 'react';
import { useFileExplorer } from '../../../hooks/useFileExplorer';
import { trpc } from '../../../service';
import { Icon } from '../../atoms/Icon/Icon';
import { Typography } from '../../atoms/Typography/Typography';
import { FileItem } from '../../molecules/FileItem/FileItem';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import { FileTreeNode } from './FileTreeNode';
import './FileExplorerSidebar.css';

export const FileExplorerSidebar: React.FC = () => {
  const { activePanel, setActivePanel, toggleSettings, setSelectedFilePath } = useWorkspace();
  const { expandedFolders, selectedFile, toggleFolder, selectFile } = useFileExplorer();

  const { data: rootEntries } = trpc.filesystemRouter.listDirectory.useQuery('.');

  const HIDDEN_ENTRIES = new Set(['node_modules', '.git', '.next', 'dist', '.turbo']);

  const sortedRootEntries = rootEntries
    ?.filter((entry) => !entry.name.startsWith('.') && !HIDDEN_ENTRIES.has(entry.name))
    .sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) {
        return a.isDirectory ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });

  const handleFileSelect = (path: string) => {
    selectFile(path);
    setSelectedFilePath(path);
    setActivePanel('CODE_EDITOR');
  };

  return (
    <div className="lilka-file-sidebar">
      <div className="sidebar-header">
        <Typography variant="label" color="surface-variant">
          Lilka Assistant
        </Typography>
        <button
          className="sidebar-settings-btn"
          onClick={toggleSettings}
          type="button"
          aria-label="Configurações"
        >
          <Icon name="gear" size={16} />
        </button>
      </div>

      <div className="sidebar-section">
        <Typography variant="label" className="section-title">
          Navegação
        </Typography>
        <div onClick={() => setActivePanel('CODE_EDITOR')}>
          <FileItem name="Mesa" type="folder" active={activePanel === 'CODE_EDITOR'} />
        </div>
        <div onClick={() => setActivePanel('AGENTS_DASHBOARD')}>
          <FileItem name="Agentes" type="folder" active={activePanel === 'AGENTS_DASHBOARD'} />
        </div>
        <div onClick={() => setActivePanel('AGENCIES_DASHBOARD')}>
          <FileItem name="Agências" type="folder" active={activePanel === 'AGENCIES_DASHBOARD'} />
        </div>
        <div onClick={() => setActivePanel('COMMANDS_DASHBOARD')}>
          <FileItem name="Comandos" type="folder" active={activePanel === 'COMMANDS_DASHBOARD'} />
        </div>
        <div onClick={() => setActivePanel('SKILLS')}>
          <FileItem name="Skills" type="file" active={activePanel === 'SKILLS'} />
        </div>
        <div onClick={() => setActivePanel('TASKS_DASHBOARD')}>
          <FileItem name="Tasks" type="file" active={activePanel === 'TASKS_DASHBOARD'} />
        </div>
        <div onClick={() => setActivePanel('HISTORY')}>
          <FileItem name="Histórico" type="file" active={activePanel === 'HISTORY'} />
        </div>
        <div onClick={() => setActivePanel('SETTINGS')}>
          <FileItem name="Configurações" type="file" active={activePanel === 'SETTINGS'} />
        </div>
      </div>

      <div className="sidebar-section sidebar-file-tree">
        <Typography variant="label" className="section-title">
          Arquivos
        </Typography>
        <div className="file-tree-root">
          {sortedRootEntries?.map((entry) => (
            <FileTreeNode
              key={entry.name}
              name={entry.name}
              path={entry.name}
              isDirectory={entry.isDirectory}
              depth={0}
              expandedFolders={expandedFolders}
              selectedFile={selectedFile}
              onToggleFolder={toggleFolder}
              onSelectFile={handleFileSelect}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
