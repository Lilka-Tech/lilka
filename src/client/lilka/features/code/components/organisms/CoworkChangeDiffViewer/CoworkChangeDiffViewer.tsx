import { type CSSProperties, useMemo } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { type CommentKey, type CommentsMap, type ReviewCommentContext } from '@/client/lilka/features/chat/components/ChangesPanel';
import { ConflictEditableColumn } from '@/client/lilka/features/code/components/organisms/CoworkChangeDiffViewer/ConflictEditableColumn';
import { ScopeDiffColumn } from '@/client/lilka/features/code/components/organisms/CoworkChangeDiffViewer/ScopeDiffColumn';
import { usePathConflictEditor } from '@/client/lilka/features/code/hooks/usePathConflictEditor';
import { formatScopePanelTitle } from '@/client/lilka/features/code/utils/coworkPendingScopes';
import type { ProjectFileConflict, ProjectFileOverlayEntry, ProjectScopeSummary } from '@/client/lilka/features/code/utils/projectFileOverlay';
import { resolveScopesForPathDiff } from '@/client/lilka/features/code/utils/projectFileOverlay';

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

const bannerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 12px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'color-mix(in oklab, var(--lk-warning) 8%, var(--lk-panel))',
  color: 'var(--lk-fg-2)',
  fontSize: 11.5,
  flexShrink: 0,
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
  display: 'flex',
  flexDirection: 'column',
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

export interface CoworkChangeDiffViewerProps {
  normalizedPath: string;
  projectRoot: string;
  workspaceBoundaryRoot: string;
  conflict: ProjectFileConflict | null;
  pathEntries: ProjectFileOverlayEntry[];
  pendingScopes: ProjectScopeSummary[];
  activeScopeId: string | null;
  focusedCommentKey: CommentKey | null;
  comments: CommentsMap;
  commentsEnabledForScope: (scope: ProjectScopeSummary) => boolean;
  onAddComment: (scopeId: string, key: CommentKey, text: string, context: ReviewCommentContext) => void;
  onRemoveComment: (scopeId: string, key: CommentKey) => void;
  onAdoptWorkspaceFile?: (input: { sourceScopeId: string; normalizedPath: string; peerScopeIds: string[] }) => void;
  isAdoptingWorkspaceFile?: boolean;
}

export function CoworkChangeDiffViewer({
  normalizedPath,
  projectRoot,
  workspaceBoundaryRoot,
  conflict,
  pathEntries,
  pendingScopes,
  activeScopeId,
  focusedCommentKey,
  comments,
  commentsEnabledForScope,
  onAddComment,
  onRemoveComment,
  onAdoptWorkspaceFile,
  isAdoptingWorkspaceFile = false,
}: CoworkChangeDiffViewerProps) {
  const scopesToShow = useMemo(
    () => resolveScopesForPathDiff(conflict, pathEntries, pendingScopes, activeScopeId),
    [activeScopeId, conflict, pathEntries, pendingScopes],
  );
  const peerScopeIds = scopesToShow.map((scope) => scope.id);
  const singleScopeEntry = !conflict && pathEntries.length === 1 ? pathEntries[0] : null;
  const pathEditor = usePathConflictEditor({
    conflict,
    singleScopeEntry,
    normalizedPath,
    projectRoot,
    workspaceBoundaryRoot,
    pendingScopes,
    enabled: Boolean(conflict || singleScopeEntry),
  });

  const scopeById = useMemo(() => new Map(pendingScopes.map((scope) => [scope.id, scope])), [pendingScopes]);
  const repositoryCompareContent = useMemo(() => {
    const draft = pathEditor.drafts.get('__repository__');
    if (!draft || draft.isLoading || draft.error) return '';
    return draft.draftContent;
  }, [pathEditor.drafts]);

  const conflictColumnProps = (target: (typeof pathEditor.targets)[number], draft: NonNullable<ReturnType<typeof pathEditor.drafts.get>>) => ({
    target,
    normalizedPath,
    savedContent: draft.savedContent,
    draftContent: draft.draftContent,
    isDirty: draft.isDirty,
    isLoading: draft.isLoading,
    error: draft.error,
    isSaving: pathEditor.savingTargetId === target.id,
    onChange: (value: string) => pathEditor.updateDraft(target.id, value),
    onCancelEdit: () => pathEditor.resetDraft(target.id),
    onSave: () => pathEditor.saveTarget(target.id),
    compareAgainstContent: target.kind === 'workspace' ? repositoryCompareContent : undefined,
  });

  if (conflict && pathEditor.viewMode === 'merged' && pathEditor.mergedTarget?.kind === 'repository') {
    const target = pathEditor.mergedTarget;
    const draft = pathEditor.drafts.get(target.id);
    return (
      <div role="region" style={rootStyle} aria-label={`Arquivo unificado ${normalizedPath}`}>
        <div style={bannerStyle}>
          <span>As versões convergiram. Editar aqui altera o repositório original.</span>
        </div>
        <div style={{ flex: 1, minHeight: 0, padding: 12, display: 'flex' }}>
          <div style={{ ...columnShellStyle, flex: 1, minWidth: 0 }}>
            <div style={{ ...columnHeaderStyle, justifyContent: 'space-between' }}>
              <span>{target.label}</span>
            </div>
            {draft ? <ConflictEditableColumn {...conflictColumnProps(target, draft)} /> : null}
          </div>
        </div>
      </div>
    );
  }

  if (conflict && pathEditor.targets.length > 0) {
    return (
      <div role="region" style={rootStyle} aria-label={`Conflito em ${normalizedPath}`}>
        <div style={bannerStyle}>
          <span>Compare e edite cada versão. A coluna do repositório original aparece primeiro quando o arquivo já foi integrado.</span>
        </div>
        <div style={scrollRowStyle}>
          {pathEditor.targets.map((target) => {
            const draft = pathEditor.drafts.get(target.id);
            const scope = target.scopeId ? scopeById.get(target.scopeId) : undefined;
            return (
              <div key={target.id} style={{ ...columnShellStyle, ...columnLayoutStyle(pathEditor.targets.length) }}>
                <div style={{ ...columnHeaderStyle, justifyContent: 'space-between' }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{target.label}</span>
                  {target.kind === 'workspace' && onAdoptWorkspaceFile && peerScopeIds.length > 1 ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={isAdoptingWorkspaceFile}
                      onClick={() =>
                        onAdoptWorkspaceFile({
                          sourceScopeId: target.scopeId as string,
                          normalizedPath,
                          peerScopeIds,
                        })
                      }
                      style={{ flexShrink: 0 }}
                    >
                      Usar esta versão
                    </Button>
                  ) : null}
                </div>
                {draft ? (
                  <ConflictEditableColumn
                    {...conflictColumnProps(target, draft)}
                    scope={scope}
                    comments={comments}
                    focusedCommentKey={focusedCommentKey}
                    commentsEnabled={scope ? commentsEnabledForScope(scope) : false}
                    onAddComment={onAddComment}
                    onRemoveComment={onRemoveComment}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (!conflict && singleScopeEntry && pathEditor.targets.length > 0) {
    if (pathEditor.targets.length === 1) {
      const target = pathEditor.targets[0];
      const draft = pathEditor.drafts.get(target.id);
      const scope = scopeById.get(singleScopeEntry.scopeId);
      return (
        <div role="region" style={rootStyle} aria-label={`Alteração em ${normalizedPath}`}>
          <div style={{ flex: 1, minHeight: 0, padding: 12, display: 'flex' }}>
            <div style={{ ...columnShellStyle, flex: 1, minWidth: 0 }}>
              <div style={columnHeaderStyle}>
                <span>{target.label}</span>
              </div>
              {draft ? (
                <ConflictEditableColumn
                  target={target}
                  normalizedPath={normalizedPath}
                  savedContent={draft.savedContent}
                  draftContent={draft.draftContent}
                  isDirty={draft.isDirty}
                  isLoading={draft.isLoading}
                  error={draft.error}
                  isSaving={pathEditor.savingTargetId === target.id}
                  onChange={(value) => pathEditor.updateDraft(target.id, value)}
                  onCancelEdit={() => pathEditor.resetDraft(target.id)}
                  onSave={() => pathEditor.saveTarget(target.id)}
                  scope={scope}
                  comments={comments}
                  focusedCommentKey={focusedCommentKey}
                  commentsEnabled={scope ? commentsEnabledForScope(scope) : false}
                  onAddComment={onAddComment}
                  onRemoveComment={onRemoveComment}
                />
              ) : null}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div role="region" style={rootStyle} aria-label={`Comparação em ${normalizedPath}`}>
        <div style={bannerStyle}>
          <span>Compare o workspace com o repositório original integrado.</span>
        </div>
        <div style={scrollRowStyle}>
          {pathEditor.targets.map((target) => {
            const draft = pathEditor.drafts.get(target.id);
            const scope = target.scopeId ? scopeById.get(target.scopeId) : undefined;
            return (
              <div key={target.id} style={{ ...columnShellStyle, ...columnLayoutStyle(pathEditor.targets.length) }}>
                <div style={columnHeaderStyle}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{target.label}</span>
                </div>
                {draft ? (
                  <ConflictEditableColumn
                    {...conflictColumnProps(target, draft)}
                    scope={scope}
                    comments={comments}
                    focusedCommentKey={focusedCommentKey}
                    commentsEnabled={scope ? commentsEnabledForScope(scope) : false}
                    onAddComment={onAddComment}
                    onRemoveComment={onRemoveComment}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div role="region" style={rootStyle} aria-label={`Diff de ${normalizedPath}`}>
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
              showAdoptAction={Boolean(conflict && onAdoptWorkspaceFile && peerScopeIds.length > 1)}
              adoptDisabled={isAdoptingWorkspaceFile}
              headerTitle={formatScopePanelTitle(scope)}
              onAdopt={
                onAdoptWorkspaceFile
                  ? () =>
                      onAdoptWorkspaceFile({
                        sourceScopeId: scope.id,
                        normalizedPath,
                        peerScopeIds,
                      })
                  : undefined
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
