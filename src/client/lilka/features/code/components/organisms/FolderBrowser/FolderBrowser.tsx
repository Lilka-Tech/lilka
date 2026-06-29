import { useFolderBrowserData } from '@client/lilka/features/code/hooks/useFolderBrowserData';
import {
  isPathWithinWorkspaceRoot,
  joinWorkspaceChildPath,
  parentWorkspacePath,
} from '@client/lilka/features/projects/resolveWorkspacePath';
import { type CSSProperties, type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';

interface FolderBrowserProps {
  onSelect: (absolutePath: string) => void;
  onCancel: () => void;
  initialPath?: string;
  restrictToRoot?: string;
  title?: string;
  description?: string;
  confirmLabel?: string;
}

const FAVORITES: Array<{ label: string; path: string; icon: IconName }> = [
  { label: 'Home', path: '~', icon: 'Folder' },
  { label: 'Projetos', path: '~/Documents/Work/Projects', icon: 'Code' },
  { label: 'Documentos', path: '~/Documents', icon: 'File' },
  { label: 'Downloads', path: '~/Downloads', icon: 'Download' },
  { label: 'Desktop', path: '~/Desktop', icon: 'Grid' },
];

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 90,
  display: 'grid',
  placeItems: 'center',
  background: 'oklch(0 0 0 / 0.42)',
  padding: 16,
};

const dialogStyle: CSSProperties = {
  position: 'relative',
  width: 'min(760px, calc(100vw - 32px))',
  height: 'min(560px, calc(100vh - 32px))',
  display: 'grid',
  gridTemplateRows: 'auto 1fr auto',
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  boxShadow: 'var(--lk-sh-pop, var(--lk-sh-3))',
  overflow: 'hidden',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  padding: '14px 16px',
  borderBottom: '1px solid var(--lk-border)',
};

const contentStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(136px, 180px) minmax(0, 1fr)',
  minHeight: 0,
  minWidth: 0,
};

const railStyle: CSSProperties = {
  borderRight: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  padding: 10,
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  minHeight: 0,
};

const bodyStyle: CSSProperties = {
  minWidth: 0,
  minHeight: 0,
  display: 'grid',
  gridTemplateRows: 'auto 1fr',
};

const pathBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: 10,
  borderBottom: '1px solid var(--lk-border)',
};

const inputStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  height: 44,
  border: '1px solid var(--lk-border)',
  borderRadius: 7,
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 12,
  padding: '0 10px',
  outline: 'none',
};

const listStyle: CSSProperties = {
  overflowY: 'auto',
  padding: 8,
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
};

const footerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '12px 16px',
  borderTop: '1px solid var(--lk-border)',
  minWidth: 0,
  flexWrap: 'wrap',
};

const touchButtonStyle: CSSProperties = {
  minWidth: 44,
  minHeight: 44,
};

const iconTouchButtonStyle: CSSProperties = {
  ...touchButtonStyle,
  width: 44,
};

function joinChildPath(base: string, name: string): string {
  return joinWorkspaceChildPath(base, name);
}

function parentPath(path: string): string {
  return parentWorkspacePath(path);
}

function normalizeComparablePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+$/, '');
}

function directoryLabel(path: string): string {
  if (path === '~') return 'Home';
  const last = path.split('/').filter(Boolean).pop();
  return last || path;
}

export function FolderBrowser({
  onSelect,
  onCancel,
  initialPath,
  restrictToRoot,
  title = 'Abrir pasta no Code',
  description = 'Escolha o diretório raiz do workspace.',
  confirmLabel,
}: FolderBrowserProps) {
  const locked = Boolean(restrictToRoot?.trim());
  const rootPath = restrictToRoot?.trim() || '';
  const defaultPath = initialPath?.trim() || rootPath || '~';
  const safeInitialPath =
    locked && rootPath && !isPathWithinWorkspaceRoot(rootPath, defaultPath) ? rootPath : defaultPath;

  const [currentPath, setCurrentPath] = useState(safeInitialPath);
  const [pathInput, setPathInput] = useState(safeInitialPath);
  const { entries, isLoading, error } = useFolderBrowserData(currentPath);
  const dialogRef = useRef<HTMLElement | null>(null);
  const pathInputRef = useRef<HTMLInputElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => {
      pathInputRef.current?.focus();
      pathInputRef.current?.select();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      restoreFocusRef.current?.focus();
    };
  }, []);

  useEffect(() => {
    setPathInput(currentPath);
  }, [currentPath]);

  const directories = useMemo(
    () => (entries ?? []).filter((entry) => entry.isDirectory && !entry.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name)),
    [entries],
  );

  const atLockedRoot = locked && normalizeComparablePath(currentPath) === normalizeComparablePath(rootPath);
  const canGoUp = locked ? !atLockedRoot && isPathWithinWorkspaceRoot(rootPath, currentPath) : currentPath !== '~' && currentPath !== '/';

  const goToPathInput = () => {
    const next = pathInput.trim();
    if (!next) return;
    if (locked && rootPath && !isPathWithinWorkspaceRoot(rootPath, next)) {
      setCurrentPath(rootPath);
      return;
    }
    setCurrentPath(next);
  };

  const navigateToPath = useCallback(
    (nextPath: string) => {
      if (locked && rootPath && !isPathWithinWorkspaceRoot(rootPath, nextPath)) return;
      setCurrentPath(nextPath);
    },
    [locked, rootPath],
  );

  const handleConfirm = () => {
    if (locked && rootPath && !isPathWithinWorkspaceRoot(rootPath, currentPath)) {
      onSelect(rootPath);
      return;
    }
    onSelect(currentPath);
  };

  const handleDialogKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
        return;
      }
      if (event.key !== 'Tab') return;

      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => !element.hasAttribute('aria-hidden') && element.offsetParent !== null);
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
        return;
      }
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    },
    [onCancel],
  );

  return (
    <div style={overlayStyle} role="presentation">
      <style>{`
        @media (max-width: 640px) {
          .lk-folder-browser-dialog {
            width: calc(100vw - 16px) !important;
            height: calc(100vh - 16px) !important;
          }

          .lk-folder-browser-content {
            grid-template-columns: minmax(0, 1fr) !important;
            grid-template-rows: auto minmax(0, 1fr) !important;
          }

          .lk-folder-browser-rail {
            border-right: 0 !important;
            border-bottom: 1px solid var(--lk-border) !important;
            flex-direction: row !important;
            overflow-x: auto !important;
          }

          .lk-folder-browser-rail-label {
            position: absolute !important;
            width: 1px !important;
            height: 1px !important;
            overflow: hidden !important;
            clip: rect(0 0 0 0) !important;
          }

          .lk-folder-browser-pathbar {
            flex-wrap: wrap !important;
          }

          .lk-folder-browser-pathbar input {
            flex-basis: 100% !important;
            order: 3 !important;
          }
        }
      `}</style>
      <div aria-hidden="true" onClick={onCancel} style={{ position: 'absolute', inset: 0, border: 0, background: 'transparent' }} />
      <section
        ref={dialogRef}
        className="lk-folder-browser-dialog"
        style={dialogStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby="folder-browser-title"
        aria-describedby="folder-browser-description"
        onKeyDown={handleDialogKeyDown}
      >
        <header style={headerStyle}>
          <div
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              display: 'grid',
              placeItems: 'center',
              background: 'var(--lk-accent-soft)',
              color: 'var(--lk-accent)',
            }}
          >
            <Icon name="Folder" size="md" />
          </div>
          <div style={{ minWidth: 0 }}>
            <div id="folder-browser-title" style={{ fontSize: 14, fontWeight: 700, color: 'var(--lk-fg)' }}>
              {title}
            </div>
            <div id="folder-browser-description" style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
              {description}
            </div>
          </div>
          <div style={{ flex: 1 }} />
          <button type="button" className="lk-btn lk-ghost lk-sm lk-icon" aria-label="Fechar seletor de pasta" onClick={onCancel} style={iconTouchButtonStyle}>
            <Icon name="X" size="sm" />
          </button>
        </header>

        <div className="lk-folder-browser-content" style={contentStyle}>
          {!locked ? (
            <nav className="lk-folder-browser-rail" style={railStyle} aria-label="Locais rápidos">
              <div
                className="lk-folder-browser-rail-label"
                style={{ padding: '4px 8px 6px', fontSize: 10.5, fontWeight: 700, color: 'var(--lk-fg-4)', textTransform: 'uppercase' }}
              >
                Locais
              </div>
              {FAVORITES.map((favorite) => {
                const active = currentPath === favorite.path;
                return (
                  <button
                    key={favorite.path}
                    type="button"
                    onClick={() => navigateToPath(favorite.path)}
                    style={{
                      minHeight: 44,
                      border: 0,
                      borderRadius: 7,
                      background: active ? 'var(--lk-accent-soft)' : 'transparent',
                      color: active ? 'var(--lk-accent)' : 'var(--lk-fg-2)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '0 8px',
                      cursor: 'pointer',
                      fontSize: 12,
                      textAlign: 'left',
                      minWidth: 0,
                    }}
                  >
                    <Icon name={favorite.icon} size="sm" />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{favorite.label}</span>
                  </button>
                );
              })}
            </nav>
          ) : null}

          <div style={{ ...bodyStyle, gridColumn: locked ? '1 / -1' : undefined }}>
            <div className="lk-folder-browser-pathbar" style={pathBarStyle}>
              <button
                type="button"
                className="lk-btn lk-ghost lk-sm lk-icon"
                onClick={() => navigateToPath(parentPath(currentPath))}
                disabled={!canGoUp}
                aria-label="Subir pasta"
                style={iconTouchButtonStyle}
              >
                <Icon name="Arrow" size="sm" style={{ transform: 'rotate(180deg)' }} />
              </button>
              {locked ? (
                <div
                  style={{
                    ...inputStyle,
                    display: 'flex',
                    alignItems: 'center',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={currentPath}
                >
                  {currentPath}
                </div>
              ) : (
                <>
                  <input
                    ref={pathInputRef}
                    value={pathInput}
                    onChange={(e) => setPathInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') goToPathInput();
                    }}
                    style={inputStyle}
                    spellCheck={false}
                    aria-label="Caminho da pasta"
                  />
                  <button type="button" className="lk-btn lk-sm" onClick={goToPathInput} aria-label="Ir para caminho digitado" style={touchButtonStyle}>
                    Ir para pasta
                  </button>
                </>
              )}
            </div>

            <div style={listStyle}>
              {isLoading && <div style={{ margin: 'auto', fontSize: 12, color: 'var(--lk-fg-3)' }}>Carregando pastas...</div>}
              {error && (
                <div style={{ margin: 'auto', maxWidth: 360, textAlign: 'center', fontSize: 12, color: 'var(--lk-err)' }}>
                  {error.message.includes('EACCES') ? 'Sem permissão para abrir esta pasta.' : 'Não foi possível listar esta pasta.'}
                </div>
              )}
              {!isLoading && !error && directories.length === 0 && (
                <div style={{ margin: 'auto', textAlign: 'center', fontSize: 12, color: 'var(--lk-fg-3)' }}>
                  Nenhuma subpasta visível aqui. Você ainda pode abrir esta pasta.
                </div>
              )}
              {directories.map((dir) => {
                const nextPath = joinChildPath(currentPath, dir.name);
                return (
                  <button
                    key={dir.name}
                    type="button"
                    onDoubleClick={() => onSelect(nextPath)}
                    onClick={() => navigateToPath(nextPath)}
                    style={{
                      minHeight: 44,
                      border: 0,
                      borderRadius: 7,
                      background: 'transparent',
                      color: 'var(--lk-fg)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '0 10px',
                      cursor: 'pointer',
                      textAlign: 'left',
                      fontSize: 12.5,
                      minWidth: 0,
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = 'var(--lk-bg-2)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent';
                    }}
                  >
                    <Icon name="Folder" size="sm" style={{ color: 'var(--lk-accent)' }} />
                    <span title={dir.name} style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {dir.name}
                    </span>
                    <Icon name="ChevR" size="sm" style={{ color: 'var(--lk-fg-4)' }} />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <footer style={footerStyle}>
          <div style={{ minWidth: 0, flex: '1 1 180px' }}>
            <div style={{ fontSize: 10.5, color: 'var(--lk-fg-4)' }}>Pasta selecionada</div>
            <div
              style={{
                fontFamily: 'var(--lk-ff-mono)',
                fontSize: 12,
                color: 'var(--lk-fg)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={currentPath}
            >
              {currentPath}
            </div>
          </div>
          <button type="button" className="lk-btn lk-sm" onClick={onCancel} style={touchButtonStyle}>
            Cancelar
          </button>
          <button type="button" className="lk-btn lk-primary lk-sm" onClick={handleConfirm} style={touchButtonStyle}>
            {confirmLabel ?? `Abrir ${directoryLabel(currentPath)}`}
          </button>
        </footer>
      </section>
    </div>
  );
}
