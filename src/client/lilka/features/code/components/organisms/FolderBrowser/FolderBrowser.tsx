import { useFolderBrowserData } from '@client/lilka/features/code/hooks/useFolderBrowserData';
import { useEffect, useState } from 'react';
import { Icon } from '@/client/lilka/components/ui/icon';
import { cn } from '@/client/lilka/lib/utils';

interface FolderBrowserProps {
  onSelect: (absolutePath: string) => void;
  onCancel: () => void;
}

export function FolderBrowser({ onSelect, onCancel }: FolderBrowserProps) {
  const [currentPath, setCurrentPath] = useState('~');

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onCancel]);

  const { entries, isLoading, error } = useFolderBrowserData(currentPath);

  const directories = (entries ?? []).filter((e) => e.isDirectory && !e.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name));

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
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/50">
      <button type="button" aria-label="Fechar seletor de pasta" className="absolute inset-0 cursor-default border-0 bg-transparent" onClick={onCancel} />
      <section className="relative flex max-h-[520px] w-[480px] flex-col overflow-hidden rounded-lg border border-[color:var(--outline-variant)] bg-[color:var(--surface-container)] shadow-[0_8px_32px_rgba(0,0,0,0.3)]">
        <div className="flex items-center justify-between border-b border-[color:var(--outline-variant)] px-4 py-3">
          <span className="text-sm font-medium text-[color:var(--on-surface)]">Select Project Folder</span>
          <button
            type="button"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border-none bg-transparent text-[color:var(--on-surface-variant)] hover:bg-[color:var(--surface-container-high)] hover:text-[color:var(--on-surface)]"
            onClick={onCancel}
          >
            <Icon name="x" size={14} />
          </button>
        </div>

        <div className="flex items-center gap-[2px] overflow-x-auto border-b border-[color:var(--outline-variant)] px-4 py-2 text-xs">
          <button
            type="button"
            className="mr-1 flex h-6 w-6 flex-shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border-none bg-transparent text-[color:var(--on-surface-variant)] hover:enabled:bg-[color:var(--surface-container-high)] hover:enabled:text-[color:var(--on-surface)] disabled:cursor-default disabled:opacity-30"
            onClick={goUp}
            disabled={isHome}
            title="Go up"
          >
            <Icon name="arrow-left" size={14} />
          </button>
          {breadcrumbSegments.map((seg, i) => (
            <span key={seg.path} className="contents">
              {i > 0 && <span className="mx-[1px] text-[color:var(--on-surface-variant)] opacity-50">/</span>}
              <button
                type="button"
                className="cursor-pointer rounded-[var(--radius-sm)] border-none bg-transparent px-1 py-[2px] font-[var(--font-family-base)] text-xs text-[color:var(--on-surface-variant)] hover:bg-[color:var(--surface-container-high)] hover:text-[color:var(--on-surface)]"
                onClick={() => setCurrentPath(seg.path)}
              >
                {seg.label}
              </button>
            </span>
          ))}
        </div>

        <div className="max-h-[320px] min-h-[200px] flex-1 overflow-y-auto py-1">
          {isLoading && <div className="flex h-20 items-center justify-center text-sm text-[color:var(--on-surface-variant)]">Loading...</div>}
          {error && (
            <div className="flex h-20 items-center justify-center text-sm text-[color:var(--error)]">
              {error.message.includes('EACCES') ? 'Permission denied' : `Error: ${error.message}`}
            </div>
          )}
          {!isLoading && !error && directories.length === 0 && (
            <div className="flex h-20 items-center justify-center text-sm text-[color:var(--on-surface-variant)]">No subdirectories</div>
          )}
          {directories.map((dir) => (
            <button
              key={dir.name}
              type="button"
              className={cn(
                'group flex w-full cursor-pointer items-center gap-2 border-none bg-transparent px-4 py-2 text-left font-[var(--font-family-base)] text-sm text-[color:var(--on-surface)]',
                '[transition:background_var(--transition-fast)] hover:bg-[color:var(--surface-container-high)]',
              )}
              onClick={() => navigateInto(dir.name)}
            >
              <Icon name="folder" size={14} />
              <span className="flex-1 overflow-hidden text-ellipsis whitespace-nowrap">{dir.name}</span>
              <Icon
                name="chevron-right"
                size={12}
                className="text-[color:var(--on-surface-variant)] opacity-0 [transition:opacity_var(--transition-fast)] group-hover:opacity-100"
              />
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[color:var(--outline-variant)] px-4 py-3">
          <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap font-[var(--font-family-mono,monospace)] text-xs text-[color:var(--on-surface-variant)]">
            {currentPath}
          </span>
          <div className="flex flex-shrink-0 gap-2">
            <button
              type="button"
              className="cursor-pointer rounded-md border border-[color:var(--outline)] bg-transparent px-3 py-1 font-[var(--font-family-base)] text-xs text-[color:var(--on-surface-variant)] [transition:background_var(--transition-fast),color_var(--transition-fast)] hover:bg-[color:var(--surface-container-high)] hover:text-[color:var(--on-surface)]"
              onClick={onCancel}
            >
              Cancel
            </button>
            <button
              type="button"
              className="cursor-pointer rounded-md border-none bg-primary px-3 py-1 font-[var(--font-family-base)] text-xs font-medium text-[color:var(--on-primary)] [transition:opacity_var(--transition-fast)] hover:opacity-90"
              onClick={() => onSelect(currentPath)}
            >
              Select this folder
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
