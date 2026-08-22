import { type CSSProperties, useMemo } from 'react';
import {
  ChangesPanel,
  type CommentKey,
  type CommentsMap,
  type ReviewCommentContext,
} from '@/client/lilka/features/chat/components/ChangesPanel';
import type { ProjectFileConflict, ProjectFileOverlayEntry, ProjectScopeSummary } from '@/client/lilka/features/code/utils/projectFileOverlay';
import { resolveScopesForPathDiff } from '@/client/lilka/features/code/utils/projectFileOverlay';
import { changeMatchesPath } from '@/client/lilka/features/code/utils/matchChangePath';
import { formatScopePanelTitle } from '@/client/lilka/features/code/utils/coworkPendingScopes';
import { trpc } from '@/client/lilka/service';

const rootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const scrollRowStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'row',
  gap: 12,
  overflowX: 'auto',
  overflowY: 'hidden',
  padding: 12,
  scrollSnapType: 'x proximity',
  WebkitOverflowScrolling: 'touch',
};

function columnLayoutStyle(entryCount: number): CSSProperties {
  if (entryCount <= 1) {
    return { flex: '1 1 auto', minWidth: 0, maxWidth: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 };
  }
  if (entryCount === 2) {
    return { flex: '1 1 0', minWidth: 320, maxWidth: '100%', display: 'flex', flexDirection: 'column', minHeight: 0, scrollSnapAlign: 'start' };
  }
  return { flex: '0 0 auto', width: 420, minWidth: 360, maxWidth: 520, display: 'flex', flexDirection: 'column', minHeight: 0, scrollSnapAlign: 'start' };
}

const columnShellStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  overflow: 'hidden',
  background: 'var(--lk-bg-2)',
  minHeight: 0,
};

const columnHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 10px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  flexShrink: 0,
  fontSize: 11.5,
  fontWeight: 650,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

function ScopeDiffColumn({
  scope,
  normalizedPath,
  comments,
  focusedCommentKey,
  commentsEnabled,
  onAddComment,
  onRemoveComment,
  layoutStyle,
  showScopeHeader,
}: {
  scope: ProjectScopeSummary;
  normalizedPath: string;
  comments: CommentsMap;
  focusedCommentKey: CommentKey | null;
  commentsEnabled: boolean;
  onAddComment: (scopeId: string, key: CommentKey, text: string, context: ReviewCommentContext) => void;
  onRemoveComment: (scopeId: string, key: CommentKey) => void;
  layoutStyle: CSSProperties;
  showScopeHeader: boolean;
}) {
  const scopeDiff = trpc.changeScopeRouter.queryChangeScopeDiff.useQuery({ scopeId: scope.id }, { staleTime: 1_000 });
  const fileChanges = useMemo(
    () => (scopeDiff.data?.changes ?? []).filter((change) => changeMatchesPath(change, normalizedPath)),
    [normalizedPath, scopeDiff.data?.changes],
  );

  return (
    <div style={{ ...columnShellStyle, ...layoutStyle }}>
      {showScopeHeader ? <div style={columnHeaderStyle}>{formatScopePanelTitle(scope)}</div> : null}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <ChangesPanel
          changes={fileChanges}
          isLoading={scopeDiff.isLoading}
          error={scopeDiff.error instanceof Error ? scopeDiff.error : scopeDiff.error ? new Error(String(scopeDiff.error)) : null}
          comments={comments}
          onAddComment={(key, text, context) => onAddComment(scope.id, key, text, context)}
          onRemoveComment={(key) => onRemoveComment(scope.id, key)}
          focusedCommentKey={focusedCommentKey}
          focusedFilePath={normalizedPath}
          commentsEnabled={commentsEnabled}
          readOnly={scopeDiff.data?.readOnly ?? false}
          showHeader={false}
          showRepositoryGroups={false}
          emptyTitle="Sem diff neste escopo"
          emptyDescription="Este chat/task não possui alteração neste arquivo."
          freshness={scopeDiff.data?.freshness ?? null}
        />
      </div>
    </div>
  );
}

export interface CoworkChangeDiffViewerProps {
  normalizedPath: string;
  conflict: ProjectFileConflict | null;
  pathEntries: ProjectFileOverlayEntry[];
  pendingScopes: ProjectScopeSummary[];
  activeScopeId: string | null;
  focusedCommentKey: CommentKey | null;
  comments: CommentsMap;
  commentsEnabledForScope: (scope: ProjectScopeSummary) => boolean;
  onAddComment: (scopeId: string, key: CommentKey, text: string, context: ReviewCommentContext) => void;
  onRemoveComment: (scopeId: string, key: CommentKey) => void;
}

export function CoworkChangeDiffViewer({
  normalizedPath,
  conflict,
  pathEntries,
  pendingScopes,
  activeScopeId,
  focusedCommentKey,
  comments,
  commentsEnabledForScope,
  onAddComment,
  onRemoveComment,
}: CoworkChangeDiffViewerProps) {
  const scopesToShow = useMemo(
    () => resolveScopesForPathDiff(conflict, pathEntries, pendingScopes, activeScopeId),
    [activeScopeId, conflict, pathEntries, pendingScopes],
  );

  return (
    <div style={rootStyle} aria-label={`Diff de ${normalizedPath}`}>
      {scopesToShow.length === 0 ? (
        <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 24, color: 'var(--lk-fg-3)', fontSize: 12.5 }}>
          Nenhum workspace pendente para este arquivo.
        </div>
      ) : (
        <div style={scrollRowStyle}>
          {scopesToShow.map((scope) => (
            <ScopeDiffColumn
              key={scope.id}
              scope={scope}
              normalizedPath={normalizedPath}
              comments={comments}
              focusedCommentKey={focusedCommentKey}
              commentsEnabled={commentsEnabledForScope(scope)}
              onAddComment={onAddComment}
              onRemoveComment={onRemoveComment}
              layoutStyle={columnLayoutStyle(scopesToShow.length)}
              showScopeHeader={scopesToShow.length > 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}
