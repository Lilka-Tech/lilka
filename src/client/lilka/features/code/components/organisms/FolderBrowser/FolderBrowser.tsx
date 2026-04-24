import { useFolderBrowserData } from '@client/lilka/features/code/hooks/useFolderBrowserData';
import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';

interface FolderBrowserProps {
  onSelect: (absolutePath: string) => void;
  onCancel: () => void;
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
  zIndex: 1000,
  display: 'grid',
  placeItems: 'center',
  background: 'oklch(0 0 0 / 0.42)',
  padding: 24,
};

const dialogStyle: CSSProperties = {
  position: 'relative',
  width: 'min(760px, calc(100vw - 48px))',
  height: 'min(560px, calc(100vh - 48px))',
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
  gridTemplateColumns: '180px 1fr',
  minHeight: 0,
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
  height: 30,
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
};

function joinChildPath(base: string, name: string): string {
  if (base === '/') return `/${name}`;
  if (base === '~') return `~/${name}`;
  return `${base.replace(/\/$/, '')}/${name}`;
}

function parentPath(path: string): string {
  if (path === '~' || path === '/') return path;
  const trimmed = path.replace(/\/$/, '');
  if (trimmed.startsWith('~/')) {
    const parts = trimmed.slice(2).split('/').filter(Boolean);
    return parts.length <= 1 ? '~' : `~/${parts.slice(0, -1).join('/')}`;
  }
  const index = trimmed.lastIndexOf('/');
  return index <= 0 ? '/' : trimmed.slice(0, index);
}

function directoryLabel(path: string): string {
  if (path === '~') return 'Home';
  const last = path.split('/').filter(Boolean).pop();
  return last || path;
}

export function FolderBrowser({ onSelect, onCancel }: FolderBrowserProps) {
  const [currentPath, setCurrentPath] = useState('~');
  const [pathInput, setPathInput] = useState('~');
  const { entries, isLoading, error } = useFolderBrowserData(currentPath);

  useEffect(() => {
    setPathInput(currentPath);
  }, [currentPath]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onCancel]);

  const directories = useMemo(
    () => (entries ?? []).filter((entry) => entry.isDirectory && !entry.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name)),
    [entries],
  );

  const isHome = currentPath === '~' || currentPath === '/';
  const goToPathInput = () => {
    const next = pathInput.trim();
    if (next) setCurrentPath(next);
  };

  return (
    <div style={overlayStyle} role="presentation">
      <button
        type="button"
        aria-label="Fechar seletor de pasta"
        onClick={onCancel}
        style={{ position: 'absolute', inset: 0, border: 0, background: 'transparent' }}
      />
      <section style={dialogStyle} role="dialog" aria-modal="true" aria-label="Escolher pasta do projeto">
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
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--lk-fg)' }}>Abrir pasta no Code</div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Escolha o diretório raiz do workspace.</div>
          </div>
          <div style={{ flex: 1 }} />
          <button type="button" className="lk-btn lk-ghost lk-sm lk-icon" aria-label="Fechar" onClick={onCancel}>
            <Icon name="X" size="sm" />
          </button>
        </header>

        <div style={contentStyle}>
          <nav style={railStyle} aria-label="Locais rápidos">
            <div style={{ padding: '4px 8px 6px', fontSize: 10.5, fontWeight: 700, color: 'var(--lk-fg-4)', textTransform: 'uppercase' }}>Locais</div>
            {FAVORITES.map((favorite) => {
              const active = currentPath === favorite.path;
              return (
                <button
                  key={favorite.path}
                  type="button"
                  onClick={() => setCurrentPath(favorite.path)}
                  style={{
                    height: 30,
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
                  }}
                >
                  <Icon name={favorite.icon} size="sm" />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{favorite.label}</span>
                </button>
              );
            })}
          </nav>

          <div style={bodyStyle}>
            <div style={pathBarStyle}>
              <button
                type="button"
                className="lk-btn lk-ghost lk-sm lk-icon"
                onClick={() => setCurrentPath(parentPath(currentPath))}
                disabled={isHome}
                aria-label="Subir pasta"
              >
                <Icon name="Arrow" size="sm" style={{ transform: 'rotate(180deg)' }} />
              </button>
              <input
                value={pathInput}
                onChange={(e) => setPathInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') goToPathInput();
                }}
                style={inputStyle}
                spellCheck={false}
                aria-label="Caminho da pasta"
              />
              <button type="button" className="lk-btn lk-sm" onClick={goToPathInput}>
                Ir
              </button>
            </div>

            <div style={listStyle}>
              {isLoading && <div style={{ margin: 'auto', fontSize: 12, color: 'var(--lk-fg-3)' }}>Carregando pastas…</div>}
              {error && (
                <div style={{ margin: 'auto', maxWidth: 360, textAlign: 'center', fontSize: 12, color: 'var(--lk-err)' }}>
                  {error.message.includes('EACCES') ? 'Sem permissão para abrir esta pasta.' : error.message}
                </div>
              )}
              {!isLoading && !error && directories.length === 0 && (
                <div style={{ margin: 'auto', textAlign: 'center', fontSize: 12, color: 'var(--lk-fg-3)' }}>Nenhuma subpasta visível aqui.</div>
              )}
              {directories.map((dir) => {
                const nextPath = joinChildPath(currentPath, dir.name);
                return (
                  <button
                    key={dir.name}
                    type="button"
                    onDoubleClick={() => onSelect(nextPath)}
                    onClick={() => setCurrentPath(nextPath)}
                    style={{
                      height: 34,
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
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = 'var(--lk-bg-2)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent';
                    }}
                  >
                    <Icon name="Folder" size="sm" style={{ color: 'var(--lk-accent)' }} />
                    <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{dir.name}</span>
                    <Icon name="ChevR" size="sm" style={{ color: 'var(--lk-fg-4)' }} />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <footer style={footerStyle}>
          <div style={{ minWidth: 0 }}>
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
            >
              {currentPath}
            </div>
          </div>
          <div style={{ flex: 1 }} />
          <button type="button" className="lk-btn lk-sm" onClick={onCancel}>
            Cancelar
          </button>
          <button type="button" className="lk-btn lk-primary lk-sm" onClick={() => onSelect(currentPath)}>
            Abrir {directoryLabel(currentPath)}
          </button>
        </footer>
      </section>
    </div>
  );
}
