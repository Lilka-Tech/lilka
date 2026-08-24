import { type CSSProperties, useMemo } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import {
  ChangesPanel,
  type CommentKey,
  type CommentsMap,
  type ReviewCommentContext,
} from '@/client/lilka/features/chat/components/ChangesPanel';
import type { ProjectScopeSummary } from '@/client/lilka/features/code/utils/projectFileOverlay';
import { changeMatchesPath } from '@/client/lilka/features/code/utils/matchChangePath';
import { trpc } from '@/client/lilka/service';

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

export function ScopeDiffColumn({
  scope,
  normalizedPath,
  comments,
  focusedCommentKey,
  commentsEnabled,
  onAddComment,
  onRemoveComment,
  layoutStyle,
  showScopeHeader,
  showAdoptAction,
  adoptDisabled,
  headerTitle,
  onAdopt,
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
  showAdoptAction: boolean;
  adoptDisabled: boolean;
  headerTitle: string;
  onAdopt?: () => void;
}) {
  const scopeDiff = trpc.changeScopeRouter.queryChangeScopeDiff.useQuery({ scopeId: scope.id }, { staleTime: 1_000 });
  const fileChanges = useMemo(
    () => (scopeDiff.data?.changes ?? []).filter((change) => changeMatchesPath(change, normalizedPath)),
    [normalizedPath, scopeDiff.data?.changes],
  );

  return (
    <div style={{ ...columnShellStyle, ...layoutStyle }}>
      {showScopeHeader ? (
        <div style={{ ...columnHeaderStyle, justifyContent: 'space-between' }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{headerTitle}</span>
          {showAdoptAction ? (
            <Button variant="ghost" size="sm" disabled={adoptDisabled} onClick={onAdopt} style={{ flexShrink: 0 }}>
              Usar esta versão
            </Button>
          ) : null}
        </div>
      ) : null}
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
