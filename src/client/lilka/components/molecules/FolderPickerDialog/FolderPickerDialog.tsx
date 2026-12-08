import { type KeyboardEvent, useCallback, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import styles from './FolderPickerDialog.module.css';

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
        <div className={styles.footer}>
          <Text as="span" size={11} tone="muted" className={styles.selectedPath}>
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
      <div className={styles.breadcrumbBar}>
        <button
          type="button"
          onClick={handleGoUp}
          className={`${styles.breadcrumbSegment} ${styles.breadcrumbNav}`}
          aria-label={uiText('components.back.6da1db')}
        >
          <Icon name="ChevL" size="sm" />
        </button>
        {breadcrumbs.map((crumb, i) => (
          <span key={crumb.path} className={styles.breadcrumbCrumb}>
            {i > 0 && <Icon name="ChevR" size="sm" className={styles.breadcrumbChevron} />}
            <button
              type="button"
              onClick={() => navigateTo(crumb.path)}
              className={styles.breadcrumbSegment}
              style={{ fontWeight: i === breadcrumbs.length - 1 ? 600 : 400 }}
            >
              {crumb.label}
            </button>
          </span>
        ))}
      </div>

      {/* Entries */}
      {/* biome-ignore lint/a11y/useSemanticElements: styled scroll container of button rows, not a semantic <ul>/<li> list */}
      <div className={styles.listContainer} role="list" aria-label={uiText('components.folders.7ee0f4')}>
        {isLoading ? (
          <Text as="div" size={13} tone="muted" className={styles.listMessage}>
            {uiText('components.loading.bca482')}
          </Text>
        ) : error ? (
          <Text as="div" size={13} tone="err" className={styles.listMessage}>
            {error?.message ?? uiText('components.could.not.list.the.folder.9b861e')}
          </Text>
        ) : entries.length === 0 ? (
          <Text as="div" size={13} tone="muted" className={styles.listMessage}>
            {uiText('components.no.subfolders.found.542881')}
          </Text>
        ) : (
          entries.map((entry) => (
            <button
              key={entry.path}
              type="button"
              className={styles.entryRow}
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
              <Icon name="Folder" size="sm" className={styles.entryIcon} />
              <span className={styles.entryName}>{entry.name}</span>
            </button>
          ))
        )}
      </div>

      {/* Manual path input toggle */}
      <div className={styles.pathInputBar}>
        {showInput ? (
          <>
            <input
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              onKeyDown={handleManualKeyDown}
              placeholder={uiText('components.projects.my.app.or.absolute.path.a9ae7e')}
              className={styles.manualInput}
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
            className={styles.manualToggle}
          >
            <Icon name="Pencil" size="sm" />

            {uiText('components.enter.path.supports.d225ce')}
          </button>
        )}
      </div>
    </Dialog>
  );
}
