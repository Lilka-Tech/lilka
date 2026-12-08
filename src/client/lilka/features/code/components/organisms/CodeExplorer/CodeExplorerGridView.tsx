import { type FileNode, sortCodeExplorerNodes } from '@client/lilka/features/code/hooks/useFileTree';
import type { GitTreeStatus } from '@client/lilka/features/code/hooks/useGitStatusDecorations';
import { type DragEvent, type MouseEvent } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { FileSystemIconGlyph } from '@/client/lilka/components/molecules/FileSystemIcon';
import { Inline } from '@/client/lilka/components/ui/layout';
import { WorkspaceGitStatusBadge } from '@/client/lilka/features/workspace-files';
import { LILKA_FILE_CONTEXT_MIME } from '@/client/lilka/hooks/useAttachments';
import { t as uiText } from '@/client/lilka/i18n';
import type { ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';
import styles from './CodeExplorerGridView.module.css';
import { CodeExplorerGridSkeleton } from './CodeExplorerLoadingSkeleton';

function iconColorForStatus(status: GitTreeStatus | null, fallback: string): string {
  if (status?.kind === 'ignored' || status?.kind === 'deleted') return 'var(--lk-fg-4)';
  return fallback;
}

function startFileDrag(event: DragEvent<HTMLElement>, node: FileNode): void {
  event.dataTransfer.effectAllowed = 'copy';
  event.dataTransfer.setData(LILKA_FILE_CONTEXT_MIME, JSON.stringify({ path: node.path, name: node.name }));
  event.dataTransfer.setData('text/plain', node.path);
}

export interface CodeExplorerGridBreadcrumb {
  name: string;
  path: string;
}

export interface CodeExplorerGridViewProps {
  items: FileNode[];
  breadcrumbs: CodeExplorerGridBreadcrumb[];
  activePath: string | null;
  isLoading: boolean;
  canGoUp: boolean;
  fileIconFor: (name: string, isDirectory: boolean, isExpanded?: boolean) => IconName;
  resolvedIconForPath: (path: string) => ResolvedIcon | undefined;
  statusForPath: (path: string, isDirectory: boolean) => GitTreeStatus | null;
  onOpenFile: (path: string) => void;
  onOpenFileInBackground: (path: string) => void;
  gridFontSize?: number;
  gridLabelFontSize?: number;
  onEnterDirectory: (path: string) => void;
  onGoUp: () => void;
  onNavigateBreadcrumb: (path: string) => void;
  onContextMenu: (node: FileNode, event: MouseEvent<HTMLElement>) => void;
  onRootContextMenu: (event: MouseEvent<HTMLElement>) => void;
}

export function CodeExplorerGridView({
  items,
  breadcrumbs,
  activePath,
  isLoading,
  canGoUp,
  fileIconFor,
  resolvedIconForPath,
  statusForPath,
  onOpenFile,
  onOpenFileInBackground,
  gridFontSize = 12,
  gridLabelFontSize = 11,
  onEnterDirectory,
  onGoUp,
  onNavigateBreadcrumb,
  onContextMenu,
  onRootContextMenu,
}: CodeExplorerGridViewProps) {
  const sortedItems = sortCodeExplorerNodes(items);

  return (
    <>
      <div role="group" className={styles.breadcrumbBar} style={{ fontSize: gridFontSize }} aria-label={uiText('code.current.location.61f6f9')}>
        {canGoUp ? (
          <button
            type="button"
            aria-label={uiText('code.back.to.previous.folder.6557b7')}
            onClick={onGoUp}
            className={`${styles.breadcrumbButton} ${styles.breadcrumbBack}`}
          >
            <Icon name="ChevL" size="sm" style={{ width: 12, height: 12 }} />
          </button>
        ) : null}
        <Inline gap={2} align="center" className={styles.breadcrumbInline}>
          {breadcrumbs.map((segment, index) => (
            <span key={segment.path} className={styles.breadcrumbSegment}>
              {index > 0 ? <span aria-hidden="true">/</span> : null}
              <button
                type="button"
                title={segment.name}
                onClick={() => onNavigateBreadcrumb(segment.path)}
                className={styles.breadcrumbButton}
                style={{
                  color: index === breadcrumbs.length - 1 ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                  fontWeight: index === breadcrumbs.length - 1 ? 600 : 400,
                }}
              >
                {segment.name}
              </button>
            </span>
          ))}
        </Inline>
      </div>
      <div className={styles.gridBody} role="grid" aria-label={uiText('code.files.and.folders.1d130c')} onContextMenu={onRootContextMenu}>
        {isLoading && sortedItems.length === 0 ? <CodeExplorerGridSkeleton /> : null}
        <div className={styles.grid}>
          {sortedItems.map((node) => {
            const gitStatus = statusForPath(node.path, node.isDirectory);
            const active = activePath === node.path;
            const deleted = gitStatus?.kind === 'deleted';
            const rowColor = deleted || gitStatus?.kind === 'ignored' ? 'var(--lk-fg-4)' : active ? 'var(--lk-fg)' : 'var(--lk-fg-2)';

            return (
              <button
                key={node.path}
                type="button"
                role="gridcell"
                title={deleted ? `${node.name} (${gitStatus?.title})` : node.name}
                aria-label={
                  node.isDirectory
                    ? uiText('code.folder.604e96', { value0: node.name })
                    : deleted
                      ? uiText('code.deleted.file.96ee0a', { value0: node.name })
                      : uiText('code.open.file.bb1160', { value0: node.name })
                }
                disabled={deleted}
                draggable={!node.isDirectory && !deleted}
                onDragStart={(event) => startFileDrag(event, node)}
                onClick={() => {
                  if (node.isDirectory) return;
                  onOpenFile(node.path);
                }}
                onAuxClick={(event) => {
                  if (node.isDirectory || event.button !== 1) return;
                  event.preventDefault();
                  event.stopPropagation();
                  onOpenFileInBackground(node.path);
                }}
                onDoubleClick={() => {
                  if (node.isDirectory) onEnterDirectory(node.path);
                  else onOpenFile(node.path);
                }}
                onContextMenu={(event) => onContextMenu(node, event)}
                className={styles.gridItemButton}
                style={{
                  background: active ? 'var(--lk-panel)' : 'transparent',
                  color: rowColor,
                }}
              >
                <FileSystemIconGlyph
                  icon={fileIconFor(node.name, node.isDirectory, false)}
                  resolvedIcon={resolvedIconForPath(node.path)}
                  isDirectory={node.isDirectory}
                  variant="tile"
                  selected={active}
                  color={iconColorForStatus(gitStatus, node.isDirectory ? 'var(--lk-accent)' : 'var(--lk-fg-4)')}
                >
                  {gitStatus && gitStatus.kind !== 'ignored' ? (
                    <span className={styles.gitBadge}>
                      <WorkspaceGitStatusBadge status={gitStatus} compact variant="dot" />
                    </span>
                  ) : null}
                </FileSystemIconGlyph>
                <span
                  className={styles.gridItemLabel}
                  style={{
                    fontSize: gridLabelFontSize,
                    textDecoration: deleted ? 'line-through' : 'none',
                  }}
                >
                  {node.name}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
