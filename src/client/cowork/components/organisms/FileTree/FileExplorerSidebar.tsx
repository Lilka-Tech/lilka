import type React from 'react';
import { Icon, type IconProps } from '@/client/shared/components/atoms/Icon';
import { LoginButton } from '@/client/shared/components/atoms/LoginButton';
import { Typography } from '@/client/shared/components/atoms/Typography';
import { FileItem } from '../../molecules/FileItem/FileItem';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import './FileExplorerSidebar.css';

const FAVORITES: { name: string; path: string; icon: IconProps['name'] }[] = [
  { name: 'Início', path: '~', icon: 'home' },
  { name: 'Mesa', path: '~/Desktop', icon: 'monitor' },
  { name: 'Documentos', path: '~/Documents', icon: 'file-text' },
  { name: 'Downloads', path: '~/Downloads', icon: 'download' },
  { name: 'Imagens', path: '~/Pictures', icon: 'image' },
  { name: 'Músicas', path: '~/Music', icon: 'music' },
];

export const FileExplorerSidebar: React.FC = () => {
  const { activePanel, setActivePanel, toggleSettings, setSelectedFilePath } = useWorkspace();

  const handleFavoriteClick = (path: string) => {
    setSelectedFilePath(path);
    setActivePanel('FILE_BROWSER');
  };

  return (
    <div className="lilka-file-sidebar">
      <div className="sidebar-scrollable">
        <div className="sidebar-section">
          <Typography variant="label" className="section-title">
            Favoritos
          </Typography>
          {FAVORITES.map((fav) => (
            <div key={fav.path} role="button" aria-label={`Abrir ${fav.name}`} onClick={() => handleFavoriteClick(fav.path)}>
              <FileItem name={fav.name} type="folder" icon={fav.icon} />
            </div>
          ))}
        </div>

        <div className="sidebar-section">
          <Typography variant="label" className="section-title">
            Gerenciamento
          </Typography>
          <div role="button" aria-label="Abrir Agentes" onClick={() => setActivePanel('AGENTS_DASHBOARD')}>
            <FileItem
              name="Agentes"
              type="file"
              icon="bot"
              active={activePanel === 'AGENTS_DASHBOARD'}
            />
          </div>
          <div role="button" aria-label="Abrir Agências" onClick={() => setActivePanel('AGENCIES_DASHBOARD')}>
            <FileItem
              name="Agências"
              type="file"
              icon="network"
              active={activePanel === 'AGENCIES_DASHBOARD'}
            />
          </div>
          <div role="button" aria-label="Abrir Comandos" onClick={() => setActivePanel('COMMANDS_DASHBOARD')}>
            <FileItem
              name="Comandos"
              type="file"
              icon="terminal"
              active={activePanel === 'COMMANDS_DASHBOARD'}
            />
          </div>
          <div role="button" aria-label="Abrir Skills" onClick={() => setActivePanel('SKILLS')}>
            <FileItem name="Skills" type="file" icon="sparkles" active={activePanel === 'SKILLS'} />
          </div>
          <div role="button" aria-label="Abrir Tasks" onClick={() => setActivePanel('TASKS_DASHBOARD')}>
            <FileItem
              name="Tasks"
              type="file"
              icon="list-checks"
              active={activePanel === 'TASKS_DASHBOARD'}
            />
          </div>
          <div role="button" aria-label="Abrir Triggers" onClick={() => setActivePanel('TRIGGERS_DASHBOARD')}>
            <FileItem
              name="Triggers"
              type="file"
              icon="zap"
              active={activePanel === 'TRIGGERS_DASHBOARD'}
            />
          </div>
        </div>
      </div>

      <div className="sidebar-footer">
        <LoginButton />
        <FileItem name="Configurações" type="file" icon="gear" onClick={toggleSettings} />
      </div>
    </div>
  );
};
