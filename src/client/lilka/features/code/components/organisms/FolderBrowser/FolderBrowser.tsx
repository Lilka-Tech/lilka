import { useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon/Icon';
import { trpc } from '@/client/lilka/service';
import './FolderBrowser.css';

interface FolderBrowserProps {
  onSelect: (absolutePath: string) => void;
  onCancel: () => void;
}

export function FolderBrowser({ onSelect, onCancel }: FolderBrowserProps) {
  const [currentPath, setCurrentPath] = useState('~');

  const {
    data: entries,
    isLoading,
    error,
  } = trpc.filesystemRouter.listDirectory.useQuery(currentPath);

  const directories = (entries ?? [])
    .filter((e) => e.isDirectory && !e.name.startsWith('.'))
    .sort((a, b) => a.name.localeCompare(b.name));

  const breadcrumbSegments: { label: string; path: string }[] = [{ label: '~', path: '~' }];
  if (currentPath !== '~' && currentPath.startsWith('~/')) {
    const parts = currentPath.slice(2).split('/').filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      breadcrumbSegments.push({
        label: parts[i],
        path: `~/${parts.slice(0, i + 1).join('/')}`,
      });
    }
  }

  const isHome = currentPath === '~';

  const goUp = () => {
    if (isHome) return;
    const parent = currentPath.replace(/\/[^/]+$/, '') || '~';
    setCurrentPath(parent);
  };

  const navigateInto = (name: string) => {
    const next = currentPath === '~' ? `~/${name}` : `${currentPath}/${name}`;
    setCurrentPath(next);
  };

  return (
    <div className="folder-browser-overlay" onClick={onCancel}>
      <div className="folder-browser" onClick={(e) => e.stopPropagation()}>
        <div className="folder-browser__header">
          <span className="folder-browser__title">Select Project Folder</span>
          <button type="button" className="folder-browser__close" onClick={onCancel}>
            <Icon name="x" size={14} />
          </button>
        </div>

        <div className="folder-browser__breadcrumb">
          <button
            type="button"
            className="folder-browser__nav-btn"
            onClick={goUp}
            disabled={isHome}
            title="Go up"
          >
            <Icon name="arrow-left" size={14} />
          </button>
          {breadcrumbSegments.map((seg, i) => (
            <span key={seg.path} style={{ display: 'contents' }}>
              {i > 0 && <span className="folder-browser__sep">/</span>}
              <button
                type="button"
                className="folder-browser__crumb"
                onClick={() => setCurrentPath(seg.path)}
              >
                {seg.label}
              </button>
            </span>
          ))}
        </div>

        <div className="folder-browser__list">
          {isLoading && <div className="folder-browser__empty">Loading...</div>}
          {error && (
            <div className="folder-browser__empty folder-browser__empty--error">
              {error.message.includes('EACCES') ? 'Permission denied' : `Error: ${error.message}`}
            </div>
          )}
          {!isLoading && !error && directories.length === 0 && (
            <div className="folder-browser__empty">No subdirectories</div>
          )}
          {directories.map((dir) => (
            <button
              key={dir.name}
              type="button"
              className="folder-browser__item"
              onClick={() => navigateInto(dir.name)}
            >
              <Icon name="folder" size={14} />
              <span className="folder-browser__item-name">{dir.name}</span>
              <Icon name="chevron-right" size={12} className="folder-browser__item-arrow" />
            </button>
          ))}
        </div>

        <div className="folder-browser__footer">
          <span className="folder-browser__path">{currentPath}</span>
          <div className="folder-browser__actions">
            <button type="button" className="folder-browser__btn-cancel" onClick={onCancel}>
              Cancel
            </button>
            <button
              type="button"
              className="folder-browser__btn-select"
              onClick={() => onSelect(currentPath)}
            >
              Select this folder
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
