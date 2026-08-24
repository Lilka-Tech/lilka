import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ChangesPanel, type CommentKey, type CommentsMap, type ReviewCommentContext } from '@/client/lilka/features/chat/components/ChangesPanel';
import { ConflictMonacoEditor } from '@/client/lilka/features/code/components/organisms/CoworkChangeDiffViewer/ConflictMonacoEditor';
import type { ProjectScopeSummary } from '@/client/lilka/features/code/utils/projectFileOverlay';
import type { ConflictEditTarget } from '@/client/lilka/features/code/utils/pathConflictState';
import { buildRepositoryWorkspaceDiff } from '@/client/lilka/features/code/utils/repositoryWorkspaceDiff';

const footerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  padding: '8px 10px',
  borderTop: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  flexShrink: 0,
};

const previewCaptionStyle: CSSProperties = {
  padding: '6px 10px',
  borderBottom: '1px solid var(--lk-border)',
  fontSize: 10.5,
  color: 'var(--lk-fg-3)',
  background: 'var(--lk-bg-2)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
};

const previewToolbarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
};

export function ConflictEditableColumn({
  target,
  normalizedPath,
  savedContent,
  draftContent,
  isDirty,
  isLoading,
  error,
  isSaving,
  onChange,
  onSave,
  onCancelEdit,
  compareAgainstContent,
  scope,
  comments,
  focusedCommentKey,
  commentsEnabled,
  onAddComment,
  onRemoveComment,
}: {
  target: ConflictEditTarget;
  normalizedPath: string;
  savedContent: string;
  draftContent: string;
  isDirty: boolean;
  isLoading: boolean;
  error: string | null;
  isSaving: boolean;
  onChange: (value: string) => void;
  onSave: () => Promise<void> | void;
  onCancelEdit: () => void;
  compareAgainstContent?: string;
  scope?: ProjectScopeSummary;
  comments?: CommentsMap;
  focusedCommentKey?: CommentKey | null;
  commentsEnabled?: boolean;
  onAddComment?: (scopeId: string, key: CommentKey, text: string, context: ReviewCommentContext) => void;
  onRemoveComment?: (scopeId: string, key: CommentKey) => void;
}) {
  const [isEditingWorkspace, setIsEditingWorkspace] = useState(false);

  useEffect(() => {
    if (target.kind !== 'workspace' || isDirty) return;
    setIsEditingWorkspace(false);
  }, [isDirty, savedContent, target.kind]);

  const workspaceComparisonChanges = useMemo(() => {
    if (target.kind !== 'workspace') return [];
    return buildRepositoryWorkspaceDiff(normalizedPath, compareAgainstContent ?? '', savedContent);
  }, [compareAgainstContent, normalizedPath, savedContent, target.kind]);

  const beginWorkspaceEdit = () => {
    if (isLoading || isSaving) return;
    setIsEditingWorkspace(true);
  };

  const backToComparison = () => {
    setIsEditingWorkspace(false);
  };

  const cancelWorkspaceEdit = () => {
    onCancelEdit();
    setIsEditingWorkspace(false);
  };

  const handleSave = async () => {
    try {
      if (isDirty) {
        await onSave();
      }
      if (target.kind === 'workspace') setIsEditingWorkspace(false);
    } catch {
      /* permanece no editor */
    }
  };

  if (target.kind === 'repository') {
    return (
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <div style={previewCaptionStyle}>
          <span>Arquivo original no repositório</span>
        </div>
        {error ? (
          <div style={{ padding: 12, fontSize: 11.5, color: 'var(--lk-err)' }}>{error}</div>
        ) : isLoading ? (
          <div style={{ padding: 12, fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Carregando arquivo…</div>
        ) : (
          <ConflictMonacoEditor
            editorKey={`${target.id}:${normalizedPath}`}
            normalizedPath={normalizedPath}
            content={draftContent}
            disabled={isLoading || isSaving}
            onChange={onChange}
          />
        )}
        <div style={footerStyle}>
          <span style={{ fontSize: 10.5, color: error ? 'var(--lk-err)' : isDirty ? 'var(--lk-run)' : 'var(--lk-fg-3)' }}>
            {error ?? (isDirty ? 'Alterações não salvas' : 'Sincronizado')}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="ghost" size="sm" disabled={isSaving || !isDirty} onClick={onCancelEdit}>
              Cancelar
            </Button>
            <Button variant="primary" size="sm" disabled={isSaving || isLoading} onClick={() => void handleSave()}>
              {isSaving ? 'Salvando…' : isDirty ? 'Salvar' : 'Concluir'}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (isEditingWorkspace) {
    return (
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <div style={previewCaptionStyle}>
          <span>Editando workspace</span>
          <div style={previewToolbarStyle}>
            <button
              type="button"
              className="lk-btn lk-ghost"
              style={{ padding: '4px 8px', minHeight: 0, fontSize: 10.5, gap: 6, display: 'inline-flex', alignItems: 'center' }}
              onClick={backToComparison}
              disabled={isSaving}
              aria-label="Voltar para o diff"
              title="Ver diff"
            >
              <Icon name="Eye" size="sm" />
              Ver diff
            </button>
          </div>
        </div>
        <ConflictMonacoEditor
          editorKey={`${target.id}:${normalizedPath}:edit`}
          normalizedPath={normalizedPath}
          content={draftContent}
          disabled={isLoading || isSaving}
          onChange={onChange}
        />
        <div style={footerStyle}>
          <span style={{ fontSize: 10.5, color: error ? 'var(--lk-err)' : isDirty ? 'var(--lk-run)' : 'var(--lk-fg-3)' }}>
            {error ?? (isDirty ? 'Alterações não salvas' : 'Sincronizado')}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="ghost" size="sm" disabled={isSaving} onClick={backToComparison}>
              Ver diff
            </Button>
            <Button variant="ghost" size="sm" disabled={isSaving} onClick={cancelWorkspaceEdit}>
              Cancelar
            </Button>
            <Button variant="primary" size="sm" disabled={isSaving || isLoading} onClick={() => void handleSave()}>
              {isSaving ? 'Salvando…' : isDirty ? 'Salvar' : 'Concluir'}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <div style={previewCaptionStyle}>
        <span>Diff: repositório atual → workspace</span>
        <div style={previewToolbarStyle}>
          <button
            type="button"
            className="lk-btn lk-ghost"
            style={{ padding: '4px 6px', minHeight: 0 }}
            onClick={beginWorkspaceEdit}
            disabled={isLoading || isSaving || Boolean(error)}
            aria-label="Editar workspace"
            title="Editar workspace"
          >
            <Icon name="Pencil" size="sm" />
          </button>
        </div>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        <ChangesPanel
          changes={workspaceComparisonChanges}
          isLoading={isLoading}
          error={error ? new Error(error) : null}
          comments={comments ?? new Map()}
          onAddComment={(key, text, context) => {
            if (scope && onAddComment) onAddComment(scope.id, key, text, context);
          }}
          onRemoveComment={(key) => {
            if (scope && onRemoveComment) onRemoveComment(scope.id, key);
          }}
          focusedCommentKey={focusedCommentKey ?? null}
          focusedFilePath={normalizedPath}
          commentsEnabled={Boolean(scope && commentsEnabled)}
          readOnly
          showHeader={false}
          showRepositoryGroups={false}
          emptyTitle="Sem diferenças"
          emptyDescription="O workspace está igual ao repositório original neste arquivo."
          freshness={null}
        />
      </div>
    </div>
  );
}
