import { type CSSProperties, type KeyboardEvent, useCallback, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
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

const breadcrumbBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: '0 0 8px',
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
  color: 'var(--lk-fg-3)',
  whiteSpace: 'nowrap',
};

const listContainerStyle: CSSProperties = {
  maxHeight: 'min(50vh, 420px)',
  overflowY: 'auto',
  padding: '0 8px',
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
  color: 'var(--lk-fg)',
};

const pathInputBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: '8px 0 0',
  borderTop: '1px solid var(--lk-border)',
  marginTop: 8,
};

const footerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  width: '100%',
  minWidth: 0,
};

const selectedPathStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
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
    if (!isOpen) return;
    setCurrentPath(initialPath?.trim() || INITIAL_HOME);
    setManualInput('');
    setShowInput(false);
  }, [isOpen, initialPath]);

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

  return (
    <Dialog
      open={isOpen}
      onClose={onCancel}
      title={uiText('components.choose.folder.7753c1')}
      size="custom"
      width={560}
      footer={
        <div style={footerStyle}>
          <Text as="span" size={11} tone="muted" style={selectedPathStyle}>
            {uiText('components.selected.e2ecc2')} {currentPath}
          </Text>
          <Button variant="ghost" size="sm" className="min-h-11 px-4" onClick={onCancel}>
            {uiText('components.cancel.c111e0')}
          </Button>
          <Button variant="primary" size="sm" className="min-h-11 px-4" onClick={handleSelectCurrent}>
            {uiText('components.select.this.folder.2227ca')}
          </Button>
        </div>
      }
    >
      {/* Breadcrumb */}
      <div style={breadcrumbBarStyle}>
        <button
          type="button"
          onClick={handleGoUp}
          style={{ ...breadcrumbSegmentStyle, display: 'inline-flex', alignItems: 'center', gap: 2 }}
          aria-label={uiText('components.back.6da1db')}
        >
          <Icon name="ChevL" size="sm" />
        </button>
        {breadcrumbs.map((crumb, i) => (
          <span key={crumb.path} style={{ display: 'inline-flex', alignItems: 'center', gap: 2, minWidth: 0 }}>
            {i > 0 && <Icon name="ChevR" size="sm" style={{ color: 'var(--lk-fg-3)', opacity: 0.5, flexShrink: 0 }} />}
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
      <div style={listContainerStyle} role="list" aria-label={uiText('components.folders.7ee0f4')}>
        {isLoading ? (
          <Text as="div" size={13} tone="muted" style={{ padding: 24, textAlign: 'center' }}>{uiText('components.loading.bca482')}</Text>
        ) : error ? (
          <Text as="div" size={13} tone="err" style={{ padding: 24, textAlign: 'center' }}>
            {error?.message ?? uiText('components.could.not.list.the.folder.9b861e')}
          </Text>
        ) : entries.length === 0 ? (
          <Text as="div" size={13} tone="muted" style={{ padding: 24, textAlign: 'center' }}>{uiText('components.no.subfolders.found.542881')}</Text>
        ) : (
          entries.map((entry) => (
            <button
              key={entry.path}
              type="button"
              style={entryRowStyle}
              onClick={() => navigateTo(entry.path)}
              onDoubleClick={() => onSelect(entry.path)}
              onFocus={(e) => {
                (e.currentTarget as HTMLElement).style.background = 'var(--lk-bg-2)';
              }}
              onBlur={(e) => {
                (e.currentTarget as HTMLElement).style.background = 'transparent';
              }}
              onMouseOver={(e) => {
                (e.currentTarget as HTMLElement).style.background = 'var(--lk-bg-2)';
              }}
              onMouseOut={(e) => {
                (e.currentTarget as HTMLElement).style.background = 'transparent';
              }}
            >
              <Icon name="Folder" size="sm" style={{ color: 'var(--lk-accent)', flexShrink: 0 }} />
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
              placeholder={uiText('components.projects.my.app.or.absolute.path.a9ae7e')}
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: 13,
                padding: '6px 8px',
                borderRadius: 6,
                border: '1px solid var(--lk-border)',
                background: 'var(--lk-bg)',
                color: 'var(--lk-fg)',
              }}
              aria-label={uiText('components.manual.path.a00be2')}
            />
            <Button variant="ghost" size="sm" className="min-h-9 shrink-0" onClick={handleManualGo}>
              {uiText('components.go.96e58e')}
            </Button>
            <Button variant="ghost" size="sm" className="min-h-9 shrink-0" onClick={() => setShowInput(false)}>
              {uiText('components.cancel.c111e0')}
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
              color: 'var(--lk-fg-3)',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              padding: '4px 0',
            }}
          >
            <Icon name="Pencil" size="sm" />

            {uiText('components.enter.path.supports.d225ce')}
          </button>
        )}
      </div>
    </Dialog>
  );
}
