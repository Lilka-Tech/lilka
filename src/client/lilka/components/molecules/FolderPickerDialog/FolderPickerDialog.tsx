import { type CSSProperties, type KeyboardEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Button } from '@/client/lilka/components/ui/button';
import { Typography } from '@/client/lilka/components/ui/typography';
import { trpc } from '@/client/lilka/service';

export interface FolderPickerDialogProps {
  isOpen: boolean;
  initialPath?: string;
  onSelect: (path: string) => void;
  onCancel: () => void;
}

interface DirectoryEntry {
  name: string;
  path: string;
  isDirectory: boolean;
}

const INITIAL_HOME = '~';

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 75,
  display: 'grid',
  placeItems: 'center',
  overflow: 'auto',
  background: 'oklch(0.2 0.01 300 / 0.45)',
  padding: 16,
};

const dialogStyle: CSSProperties = {
  position: 'relative',
  zIndex: 1,
  display: 'flex',
  flexDirection: 'column',
  width: 'min(560px, calc(100vw - 32px))',
  maxHeight: 'calc(100dvh - 32px)',
  borderRadius: 'var(--radius-lg)',
  border: '1px solid var(--outline-variant)',
  background: 'var(--surface-container-high)',
  overflow: 'hidden',
  outline: 'none',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--spacing-3)',
  padding: 'var(--spacing-4) var(--spacing-4) var(--spacing-2)',
};

const breadcrumbBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: '0 var(--spacing-4) var(--spacing-2)',
  minWidth: 0,
  overflow: 'hidden',
};

const breadcrumbSegmentStyle: CSSProperties = {
  background: 'none',
  border: 'none',
  padding: '2px 4px',
  borderRadius: 4,
  cursor: 'pointer',
  fontSize: 12,
  lineHeight: 1.3,
  color: 'var(--on-surface-variant)',
  whiteSpace: 'nowrap',
};

const listContainerStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  padding: '0 var(--spacing-2)',
};

const entryRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '6px 10px',
  borderRadius: 6,
  cursor: 'pointer',
  background: 'transparent',
  border: 'none',
  width: '100%',
  textAlign: 'left',
  fontSize: 13,
  lineHeight: 1.45,
  color: 'var(--on-surface)',
};

const pathInputBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: 'var(--spacing-2) var(--spacing-4)',
  borderTop: '1px solid var(--outline-variant)',
};

const footerStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 'var(--spacing-3)',
  padding: 'var(--spacing-2) var(--spacing-4) var(--spacing-4)',
};

function buildBreadcrumbs(path: string): { label: string; path: string }[] {
  if (path === '~' || path === '/') return [{ label: path, path }];

  const isTilde = path.startsWith('~/');
  const prefix = isTilde ? '~' : '';
  const rest = isTilde ? path.slice(2) : path.startsWith('/') ? path.slice(1) : path;
  const segments = rest.split('/').filter(Boolean);

  const crumbs: { label: string; path: string }[] = [{ label: isTilde ? '~' : '/', path: isTilde ? '~' : '/' }];
  let accumulated = prefix || '/';
  for (const seg of segments) {
    accumulated = accumulated === '/' ? `/${seg}` : `${accumulated}/${seg}`;
    crumbs.push({ label: seg, path: accumulated });
  }
  return crumbs;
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

export function FolderPickerDialog({ isOpen, initialPath, onSelect, onCancel }: FolderPickerDialogProps) {
  const idBase = useId();
  const titleId = `${idBase}-title`;
  const dialogRef = useRef<HTMLElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  const [currentPath, setCurrentPath] = useState(initialPath?.trim() || INITIAL_HOME);
  const [manualInput, setManualInput] = useState('');
  const [showInput, setShowInput] = useState(false);

  const { data: rawEntries, isLoading, error } = trpc.filesystemRouter.listDirectory.useQuery({ path: currentPath }, { enabled: isOpen });

  const entries: DirectoryEntry[] = (rawEntries ?? [])
    .map((e: Record<string, unknown>) => ({
      name: (e.name as string) ?? '',
      path: (e.path as string) ?? '',
      isDirectory: Boolean(e.isDirectory),
    }))
    .filter((e: DirectoryEntry) => e.isDirectory)
    .sort((a: DirectoryEntry, b: DirectoryEntry) => a.name.localeCompare(b.name));

  useEffect(() => {
    if (isOpen) {
      previouslyFocusedRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setCurrentPath(initialPath?.trim() || INITIAL_HOME);
      setManualInput('');
      setShowInput(false);
    }
    return () => {
      if (isOpen) {
        previouslyFocusedRef.current?.focus();
        previouslyFocusedRef.current = null;
      }
    };
  }, [isOpen, initialPath]);

  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => dialogRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
        return;
      }
      if (e.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true');
      if (focusable.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isOpen, onCancel]);

  const navigateTo = useCallback((path: string) => {
    setCurrentPath(path);
    setShowInput(false);
  }, []);

  const handleGoUp = useCallback(() => {
    setCurrentPath((prev) => parentPath(prev));
    setShowInput(false);
  }, []);

  const handleManualGo = useCallback(() => {
    const trimmed = manualInput.trim();
    if (!trimmed) return;
    setCurrentPath(trimmed);
    setShowInput(false);
    setManualInput('');
  }, [manualInput]);

  const handleManualKeyDown = useCallback(
    (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleManualGo();
      }
    },
    [handleManualGo],
  );

  const handleSelectCurrent = useCallback(() => {
    onSelect(currentPath);
  }, [currentPath, onSelect]);

  const breadcrumbs = buildBreadcrumbs(currentPath);

  if (!isOpen) return null;

  return (
    <div style={overlayStyle}>
      <button
        type="button"
        style={{ position: 'absolute', inset: 0, cursor: 'default', border: 'none', background: 'transparent' }}
        aria-label="Cancelar"
        tabIndex={-1}
        onClick={onCancel}
      />
      <section ref={dialogRef} style={dialogStyle} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        {/* Header */}
        <div style={headerStyle}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Typography variant="title" id={titleId}>
              Escolher pasta
            </Typography>
          </div>
          <Button variant="ghost" size="icon" className="min-h-9 min-w-9 shrink-0" aria-label="Fechar" onClick={onCancel}>
            <Icon name="X" size="sm" aria-hidden="true" />
          </Button>
        </div>

        {/* Breadcrumb */}
        <div style={breadcrumbBarStyle}>
          <button
            type="button"
            onClick={handleGoUp}
            style={{ ...breadcrumbSegmentStyle, display: 'inline-flex', alignItems: 'center', gap: 2 }}
            aria-label="Voltar"
          >
            <Icon name="ChevL" size="sm" />
          </button>
          {breadcrumbs.map((crumb, i) => (
            <span key={crumb.path} style={{ display: 'inline-flex', alignItems: 'center', gap: 2, minWidth: 0 }}>
              {i > 0 && <Icon name="ChevR" size="sm" style={{ color: 'var(--on-surface-variant)', opacity: 0.5, flexShrink: 0 }} />}
              <button
                type="button"
                onClick={() => navigateTo(crumb.path)}
                style={{ ...breadcrumbSegmentStyle, fontWeight: i === breadcrumbs.length - 1 ? 600 : 400 }}
              >
                {crumb.label}
              </button>
            </span>
          ))}
        </div>

        {/* Entries */}
        {/* biome-ignore lint/a11y/useSemanticElements: styled scroll container of button rows, not a semantic <ul>/<li> list */}
        <div style={listContainerStyle} role="list" aria-label="Pastas">
          {isLoading ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--on-surface-variant)', fontSize: 13 }}>Carregando…</div>
          ) : error ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--error)', fontSize: 13 }}>{error?.message ?? 'Não foi possível listar a pasta.'}</div>
          ) : entries.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--on-surface-variant)', fontSize: 13 }}>Nenhuma sub-pasta encontrada.</div>
          ) : (
            entries.map((entry) => (
              <button
                key={entry.path}
                type="button"
                style={entryRowStyle}
                onClick={() => navigateTo(entry.path)}
                onDoubleClick={() => onSelect(entry.path)}
                onFocus={(e) => {
                  (e.currentTarget as HTMLElement).style.background = 'var(--surface-container)';
                }}
                onBlur={(e) => {
                  (e.currentTarget as HTMLElement).style.background = 'transparent';
                }}
                onMouseOver={(e) => {
                  (e.currentTarget as HTMLElement).style.background = 'var(--surface-container)';
                }}
                onMouseOut={(e) => {
                  (e.currentTarget as HTMLElement).style.background = 'transparent';
                }}
              >
                <Icon name="Folder" size="sm" style={{ color: 'var(--primary)', flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.name}</span>
              </button>
            ))
          )}
        </div>

        {/* Manual path input toggle */}
        <div style={pathInputBarStyle}>
          {showInput ? (
            <>
              <input
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                onKeyDown={handleManualKeyDown}
                placeholder="~/projetos/meu-app ou /caminho/absoluto"
                style={{
                  flex: 1,
                  minWidth: 0,
                  fontSize: 13,
                  padding: '6px 8px',
                  borderRadius: 6,
                  border: '1px solid var(--outline-variant)',
                  background: 'var(--surface)',
                  color: 'var(--on-surface)',
                  outline: 'none',
                }}
                aria-label="Caminho manual"
              />
              <Button variant="ghost" size="sm" className="min-h-9 shrink-0" onClick={handleManualGo}>
                Ir
              </Button>
              <Button variant="ghost" size="sm" className="min-h-9 shrink-0" onClick={() => setShowInput(false)}>
                Cancelar
              </Button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                setManualInput(currentPath);
                setShowInput(true);
              }}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                fontSize: 12,
                color: 'var(--on-surface-variant)',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                padding: '4px 0',
              }}
            >
              <Icon name="Pencil" size="sm" />
              Digitar caminho (aceita ~/)
            </button>
          )}
        </div>

        {/* Footer — current path & actions */}
        <div
          style={{
            padding: '0 var(--spacing-4) var(--spacing-1)',
            fontSize: 11,
            color: 'var(--on-surface-variant)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          Selecionado: {currentPath}
        </div>
        <div style={footerStyle}>
          <Button variant="ghost" size="sm" className="min-h-11 px-4" onClick={onCancel}>
            Cancelar
          </Button>
          <Button variant="primary" size="sm" className="min-h-11 px-4" onClick={handleSelectCurrent}>
            Selecionar esta pasta
          </Button>
        </div>
      </section>
    </div>
  );
}
