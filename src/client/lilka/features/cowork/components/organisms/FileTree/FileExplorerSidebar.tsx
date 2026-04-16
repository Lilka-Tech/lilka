import type React from 'react';
import { type IconProps } from '@/client/lilka/components/ui/icon';
import { Typography } from '@/client/lilka/components/ui/typography';
import { FileItem } from '../../FileItem/FileItem';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import { LoginButton } from './LoginButton';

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
    <div className="flex h-full flex-col overflow-hidden">
      <div className="min-h-0 flex-1 overflow-y-auto px-[var(--spacing-4)] pt-[var(--spacing-4)]">
        <div className="mb-[var(--spacing-4)]">
          <Typography
            variant="label"
            className="mb-[var(--spacing-3)] pl-[var(--spacing-3)] text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-[var(--on-surface-variant)]"
          >
            Favoritos
          </Typography>
          {FAVORITES.map((fav) => (
            <button
              type="button"
              key={fav.path}
              aria-label={`Abrir ${fav.name}`}
              className="block w-full border-0 bg-transparent p-0 text-left"
              onClick={() => handleFavoriteClick(fav.path)}
            >
              <FileItem name={fav.name} type="folder" icon={fav.icon} />
            </button>
          ))}
        </div>
      </div>

      <div className="shrink-0 border-t border-[var(--outline-variant)] px-[var(--spacing-4)] py-[var(--spacing-3)]">
        <LoginButton />
      </div>
    </div>
  );
};
