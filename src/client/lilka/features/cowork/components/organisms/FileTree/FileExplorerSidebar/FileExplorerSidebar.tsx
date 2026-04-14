import { FileItem } from '@client/lilka/features/cowork/components/molecules/FileItem/FileItem';
import { useWorkspace } from '@client/lilka/features/cowork/components/pages/Workspace/WorkspaceContext';
import type React from 'react';
import { type IconProps } from '@/client/lilka/components/atoms/Icon';
import { LoginButton } from '@/client/lilka/components/atoms/LoginButton';
import { Typography } from '@/client/lilka/components/atoms/Typography';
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
  const { setActivePanel, setSelectedFilePath } = useWorkspace();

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
            <button
              key={fav.path}
              type="button"
              className="sidebar-favorite-button"
              aria-label={`Abrir ${fav.name}`}
              onClick={() => handleFavoriteClick(fav.path)}
            >
              <FileItem name={fav.name} type="folder" icon={fav.icon} />
            </button>
          ))}
        </div>
      </div>

      <div className="sidebar-footer">
        <LoginButton />
      </div>
    </div>
  );
};
