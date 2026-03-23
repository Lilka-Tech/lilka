import type React from 'react';
import { Icon } from '../../atoms/Icon/Icon';
import { Typography } from '../../atoms/Typography/Typography';
import { FileItem } from '../../molecules/FileItem/FileItem';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import './FileExplorerSidebar.css';

export const FileExplorerSidebar: React.FC = () => {
  const { activePanel, setActivePanel, toggleSettings } = useWorkspace();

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
          Organização
        </Typography>
        <div onClick={() => setActivePanel('CODE_EDITOR')}>
          <FileItem name="Mesa" type="folder" active={activePanel === 'CODE_EDITOR'} />
        </div>
        <div onClick={() => setActivePanel('AGENCY_DASHBOARD')}>
          <FileItem
            name="Aplicativos (Agências)"
            type="folder"
            active={activePanel === 'AGENCY_DASHBOARD'}
          />
        </div>
        <div onClick={() => setActivePanel('AGENTS_DASHBOARD')}>
          <FileItem name="Agentes" type="folder" active={activePanel === 'AGENTS_DASHBOARD'} />
        </div>
        <div onClick={() => setActivePanel('CREATE_AGENT')} style={{ marginLeft: '1.25rem' }}>
          <FileItem name="Criar Agente" type="file" active={activePanel === 'CREATE_AGENT'} />
        </div>
        <div onClick={() => setActivePanel('AGENCIES_DASHBOARD')}>
          <FileItem name="Agências" type="folder" active={activePanel === 'AGENCIES_DASHBOARD'} />
        </div>
        <div onClick={() => setActivePanel('COMMANDS_DASHBOARD')}>
          <FileItem name="Comandos" type="folder" active={activePanel === 'COMMANDS_DASHBOARD'} />
        </div>
        <div onClick={() => setActivePanel('DOWNLOADS')}>
          <FileItem name="Downloads" type="folder" active={activePanel === 'DOWNLOADS'} />
        </div>
        <div onClick={() => setActivePanel('SKILLS')}>
          <FileItem name="Skills & Ferramentas" type="file" active={activePanel === 'SKILLS'} />
        </div>
      </div>

      <div className="sidebar-section">
        <Typography variant="label" className="section-title">
          Sistema
        </Typography>
        <div onClick={() => setActivePanel('HISTORY')}>
          <FileItem name="Histórico de Execuções" type="file" active={activePanel === 'HISTORY'} />
        </div>
        <div onClick={() => setActivePanel('SETTINGS')}>
          <FileItem
            name="Configurações & Provedores"
            type="file"
            active={activePanel === 'SETTINGS'}
          />
        </div>
      </div>
    </div>
  );
};
