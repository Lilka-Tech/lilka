import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { useAutoScroll } from '@/client/lilka/hooks/useAutoScroll';
import type { DiffLine, FileChangeEntry, FileChangeStatus } from '@/server/lilka/conversation-changes/domain/types/file-change.types';

// ─── Comment System Types ──────────────────────────────────────────────────────

export type CommentKey = string;
export type CommentsMap = Map<CommentKey, string>;
export type ReviewCommentContext = {
  repositoryId?: string;
  repositoryRelativePath?: string;
  workspaceRelativePath?: string;
  filePath: string;
  line: number;
  side: 'added' | 'removed' | 'context';
  hunk: string;
};

export type BundlePromotionStatus = {
  status: 'pending' | 'running' | 'blocked' | 'partial' | 'failed' | 'conflicted' | 'complete';
  error: string | null;
  members: Array<{
    repositoryId: string;
    repositoryRelativePath: string;
    status: 'pending' | 'running' | 'complete' | 'conflicted' | 'failed';
    error: string | null;
  }>;
};

export function makeCommentKey(context: ReviewCommentContext): CommentKey {
  return context.repositoryId
    ? JSON.stringify([context.repositoryId, context.filePath, context.side, context.line, context.hunk])
    : JSON.stringify([context.filePath, context.side, context.line, context.hunk]);
}

// ─── Props ─────────────────────────────────────────────────────────────────────

export interface ChangesPanelProps {
  changes: FileChangeEntry[];
  isLoading: boolean;
  error: Error | null;
  comments: CommentsMap;
  onAddComment: (key: CommentKey, text: string, context: ReviewCommentContext) => void;
  onRemoveComment: (key: CommentKey) => void;
  focusedCommentKey?: CommentKey | null;
  focusedFilePath?: string | null;
  commentsEnabled?: boolean;
  readOnly?: boolean;
  showHeader?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  freshness?: 'live' | 'reconciling' | 'stale' | 'failed' | null;
  repositoryIssues?: Array<{ repositoryRelativePath: string; freshness: 'stale' | 'failed'; statusReason?: string | null }>;
  promotion?: BundlePromotionStatus | null;
  showRepositoryGroups?: boolean;
}

// ─── Styles ────────────────────────────────────────────────────────────────────

const panelRootStyle: CSSProperties = {
  display: 'flex',
  flex: 1,
  flexDirection: 'column',
  width: '100%',
  height: '100%',
  minHeight: 0,
  minWidth: 0,
  background: 'var(--lk-bg-2)',
};

const panelHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '10px 14px',
  borderBottom: '1px solid var(--lk-border)',
  flexShrink: 0,
  minWidth: 0,
};

const panelTitleStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--lk-fg)',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

const badgeStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: 18,
  height: 18,
  padding: '0 5px',
  borderRadius: 999,
  fontSize: 10,
  fontWeight: 600,
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
};

const commentBadgeStyle: CSSProperties = {
  ...badgeStyle,
  background: 'color-mix(in oklab, var(--lk-warning) 15%, transparent)',
  color: 'var(--lk-warning)',
};

const integratedBadgeStyle: CSSProperties = {
  ...badgeStyle,
  background: 'color-mix(in oklab, var(--lk-ok) 15%, transparent)',
  color: 'var(--lk-ok)',
};

const scrollerStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  padding: '12px 0',
  minHeight: 0,
};

const fileCardStyle: CSSProperties = {
  marginBottom: 2,
  minWidth: 0,
};

const fileHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 14px',
  cursor: 'pointer',
  userSelect: 'none',
  minWidth: 0,
  width: '100%',
  border: 0,
  background: 'transparent',
  color: 'inherit',
  font: 'inherit',
  textAlign: 'left',
};

const filePathStyle: CSSProperties = {
  fontSize: 11.5,
  fontFamily: 'var(--lk-ff-mono)',
  color: 'var(--lk-fg)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
  flex: 1,
};

const statusBadgeBaseStyle: CSSProperties = {
  fontSize: 9.5,
  fontWeight: 600,
  padding: '1px 5px',
  borderRadius: 4,
  textTransform: 'uppercase',
  letterSpacing: 0.3,
  flexShrink: 0,
};

const hunkContainerStyle: CSSProperties = {
  margin: '0 8px 8px',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  overflow: 'hidden',
  fontSize: 11,
  fontFamily: 'var(--lk-ff-mono)',
  lineHeight: 1.5,
};

const hunkHeaderStyle: CSSProperties = {
  padding: '3px 10px',
  background: 'color-mix(in oklab, var(--lk-info) 8%, var(--lk-bg-2))',
  borderBottom: '1px solid var(--lk-border)',
  color: 'var(--lk-fg-3)',
  fontSize: 10,
};

const lineStyle: CSSProperties = {
  display: 'flex',
  minHeight: 20,
  alignItems: 'stretch',
  position: 'relative',
};

const lineAddedStyle: CSSProperties = {
  ...lineStyle,
  background: 'color-mix(in oklab, var(--lk-ok) 8%, transparent)',
};

const lineRemovedStyle: CSSProperties = {
  ...lineStyle,
  background: 'color-mix(in oklab, var(--lk-err) 8%, transparent)',
};

const lineContextStyle: CSSProperties = {
  ...lineStyle,
  background: 'transparent',
};

const lineNumberStyle: CSSProperties = {
  width: 36,
  flexShrink: 0,
  textAlign: 'right',
  padding: '0 6px 0 4px',
  color: 'var(--lk-fg-4)',
  userSelect: 'none',
  fontSize: 10,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
};

const lineContentStyle: CSSProperties = {
  flex: 1,
  padding: '0 8px',
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-all',
  minWidth: 0,
  display: 'flex',
  alignItems: 'center',
};

const lineGutterStyle: CSSProperties = {
  width: 22,
  flexShrink: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const gutterButtonStyle: CSSProperties = {
  width: 16,
  height: 16,
  borderRadius: 4,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  color: 'var(--lk-accent)',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 0,
  flexShrink: 0,
  transition: 'opacity 0.1s, border-color 0.1s, background 0.1s',
};

const commentInputContainerStyle: CSSProperties = {
  padding: '6px 14px 6px 42px',
  background: 'color-mix(in oklab, var(--lk-warning) 5%, var(--lk-bg-2))',
  borderTop: '1px solid color-mix(in oklab, var(--lk-warning) 20%, var(--lk-border))',
  borderBottom: '1px solid color-mix(in oklab, var(--lk-warning) 20%, var(--lk-border))',
};

const commentTextareaStyle: CSSProperties = {
  width: '100%',
  minHeight: 48,
  padding: '6px 8px',
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  fontSize: 11.5,
  fontFamily: 'var(--lk-ff)',
  color: 'var(--lk-fg)',
  resize: 'vertical',
  outline: 'none',
};

const commentActionsStyle: CSSProperties = {
  display: 'flex',
  gap: 6,
  marginTop: 4,
  justifyContent: 'flex-end',
};

const existingCommentStyle: CSSProperties = {
  padding: '4px 14px 4px 42px',
  background: 'color-mix(in oklab, var(--lk-warning) 5%, var(--lk-bg-2))',
  borderTop: '1px solid color-mix(in oklab, var(--lk-warning) 15%, var(--lk-border))',
  fontSize: 11,
  color: 'var(--lk-fg-2)',
  display: 'flex',
  alignItems: 'flex-start',
  gap: 6,
};

const emptyWrapStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
};

const cleanStateStyle: CSSProperties = {
  width: 'min(100%, 360px)',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  textAlign: 'center',
  padding: '0 24px',
};

const cleanStateIconStyle: CSSProperties = {
  width: 36,
  height: 36,
  display: 'grid',
  placeItems: 'center',
  borderRadius: 9,
  background: 'var(--lk-bg-3)',
  color: 'var(--lk-fg-3)',
  marginBottom: 14,
};

const cleanStateTitleStyle: CSSProperties = {
  margin: 0,
  color: 'var(--lk-fg)',
  fontSize: 13,
  fontWeight: 650,
  lineHeight: 1.4,
};

const cleanStateDescriptionStyle: CSSProperties = {
  margin: '6px 0 0',
  maxWidth: 300,
  color: 'var(--lk-fg-3)',
  fontSize: 11.5,
  lineHeight: 1.55,
};

const loadingStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
  color: 'var(--lk-fg-3)',
  fontSize: 12,
};

// ─── Status Badge ──────────────────────────────────────────────────────────────

function statusColor(status: FileChangeStatus): { bg: string; fg: string } {
  switch (status) {
    case 'added':
      return { bg: 'color-mix(in oklab, var(--lk-ok) 15%, transparent)', fg: 'var(--lk-ok)' };
    case 'deleted':
      return { bg: 'color-mix(in oklab, var(--lk-err) 15%, transparent)', fg: 'var(--lk-err)' };
    case 'renamed':
      return { bg: 'color-mix(in oklab, var(--lk-info) 15%, transparent)', fg: 'var(--lk-info)' };
    default:
      return { bg: 'color-mix(in oklab, var(--lk-warning) 15%, transparent)', fg: 'var(--lk-warning)' };
  }
}

function StatusBadge({ status }: { status: FileChangeStatus }) {
  const { bg, fg } = statusColor(status);
  return <span style={{ ...statusBadgeBaseStyle, background: bg, color: fg }}>{status}</span>;
}

// ─── Diff Line Component ───────────────────────────────────────────────────────

function DiffLineRow({
  line,
  filePath,
  reviewIdentity,
  hunk,
  commentKey,
  hasComment,
  commentText,
  activeCommentKey,
  onStartComment,
  onAddComment,
  onRemoveComment,
  onCancelComment,
  commentsEnabled,
}: {
  line: DiffLine;
  filePath: string;
  reviewIdentity?: Pick<ReviewCommentContext, 'repositoryId' | 'repositoryRelativePath' | 'workspaceRelativePath'>;
  hunk: string;
  commentKey: CommentKey;
  hasComment: boolean;
  commentText?: string;
  activeCommentKey: CommentKey | null;
  onStartComment: (key: CommentKey) => void;
  onAddComment: (key: CommentKey, text: string, context: ReviewCommentContext) => void;
  onRemoveComment: (key: CommentKey) => void;
  onCancelComment: () => void;
  commentsEnabled: boolean;
}) {
  const [draft, setDraft] = useState('');
  const commentInputRef = useRef<HTMLTextAreaElement>(null);
  const isActive = activeCommentKey === commentKey;
  const lineNum = line.type === '-' ? line.oldLineNumber : line.newLineNumber;

  const rowStyle = line.type === '+' ? lineAddedStyle : line.type === '-' ? lineRemovedStyle : lineContextStyle;

  useEffect(() => {
    if (!isActive) return;
    setDraft(commentText ?? '');
    window.requestAnimationFrame(() => commentInputRef.current?.focus());
  }, [commentText, isActive]);

  const handleSave = () => {
    if (draft.trim()) {
      onAddComment(commentKey, draft.trim(), {
        ...reviewIdentity,
        filePath,
        line: lineNum ?? 1,
        side: line.type === '+' ? 'added' : line.type === '-' ? 'removed' : 'context',
        hunk,
      });
    }
    onCancelComment();
    setDraft('');
  };

  return (
    <>
      <section
        style={rowStyle}
        className="lk-diff-line-row"
        data-comment-key={commentKey}
        tabIndex={hasComment ? -1 : undefined}
        aria-label={hasComment ? `Linha ${lineNum ?? ''} com comentário` : undefined}
      >
        {commentsEnabled && (
          <div style={lineGutterStyle}>
            {!hasComment && (
              <button
                type="button"
                className="lk-gutter-btn"
                style={gutterButtonStyle}
                onClick={() => onStartComment(commentKey)}
                aria-label="Adicionar comentário"
              >
                <Icon name="Plus" size="sm" style={{ width: 10, height: 10 }} />
              </button>
            )}
          </div>
        )}
        <div style={lineNumberStyle}>
          <span>{lineNum ?? ''}</span>
        </div>
        <div style={lineContentStyle}>
          <span style={{ color: line.type === '+' ? 'var(--lk-ok)' : line.type === '-' ? 'var(--lk-err)' : 'inherit' }}>
            {line.type !== ' ' ? line.type : '\u00A0'}
          </span>
          <span style={{ marginLeft: 4 }}>{line.content}</span>
        </div>
      </section>

      {hasComment && !isActive && (
        <div style={existingCommentStyle}>
          <Icon name="Chat" size="sm" style={{ flexShrink: 0, marginTop: 1, width: 12, height: 12 }} />
          <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{commentText}</span>
          <button
            type="button"
            onClick={() => onStartComment(commentKey)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--lk-fg-3)', fontSize: 10 }}
            aria-label="Editar comentário"
          >
            Editar
          </button>
          <button
            type="button"
            onClick={() => onRemoveComment(commentKey)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--lk-fg-4)', fontSize: 10 }}
            aria-label="Remover comentário"
          >
            ✕
          </button>
        </div>
      )}

      {isActive && (
        <div style={commentInputContainerStyle}>
          <textarea
            ref={commentInputRef}
            style={commentTextareaStyle}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Adicione um comentário sobre esta alteração..."
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleSave();
              if (e.key === 'Escape') {
                onCancelComment();
                setDraft('');
              }
            }}
          />
          <div style={commentActionsStyle}>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                onCancelComment();
                setDraft('');
              }}
            >
              Cancelar
            </Button>
            <Button variant="primary" size="sm" onClick={handleSave} disabled={!draft.trim()}>
              Salvar
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

// ─── File Change Card ──────────────────────────────────────────────────────────

function FileChangeCard({
  entry,
  comments,
  activeCommentKey,
  onStartComment,
  onAddComment,
  onRemoveComment,
  onCancelComment,
  commentsEnabled,
}: {
  entry: FileChangeEntry;
  comments: CommentsMap;
  activeCommentKey: CommentKey | null;
  onStartComment: (key: CommentKey) => void;
  onAddComment: (key: CommentKey, text: string, context: ReviewCommentContext) => void;
  onRemoveComment: (key: CommentKey) => void;
  onCancelComment: () => void;
  commentsEnabled: boolean;
}) {
  const [collapsed, setCollapsed] = useState(false);

  const displayPath = entry.oldPath && entry.oldPath !== entry.path ? `${entry.oldPath} → ${entry.path}` : entry.path;

  return (
    <div style={fileCardStyle} data-change-path={entry.path}>
      <button
        type="button"
        style={fileHeaderStyle}
        onClick={() => setCollapsed(!collapsed)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') setCollapsed(!collapsed);
        }}
        aria-expanded={!collapsed}
      >
        <Icon name={collapsed ? 'ChevR' : 'Chev'} size="sm" style={{ width: 12, height: 12, flexShrink: 0, color: 'var(--lk-fg-3)' }} />
        <span style={filePathStyle} title={displayPath}>
          {displayPath}
        </span>
        <StatusBadge status={entry.status} />
      </button>

      {!collapsed &&
        entry.hunks.map((hunk, hunkIdx) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: hunks are stable per entry
          <div key={hunkIdx} style={hunkContainerStyle}>
            <div style={hunkHeaderStyle}>
              @@ -{hunk.oldStart},{hunk.oldCount} +{hunk.newStart},{hunk.newCount} @@
            </div>
            {hunk.lines.map((line, lineIdx) => {
              const lineNum = line.type === '-' ? line.oldLineNumber : line.newLineNumber;
              const hunkLabel = `@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@`;
              const key = makeCommentKey({
                repositoryId: entry.repositoryId,
                repositoryRelativePath: entry.repositoryRelativePath,
                workspaceRelativePath: entry.workspaceRelativePath,
                filePath: entry.path,
                line: lineNum ?? lineIdx,
                side: line.type === '+' ? 'added' : line.type === '-' ? 'removed' : 'context',
                hunk: hunkLabel,
              });
              return (
                <DiffLineRow
                  // biome-ignore lint/suspicious/noArrayIndexKey: lines are stable within a hunk
                  key={lineIdx}
                  line={line}
                  filePath={entry.path}
                  reviewIdentity={{
                    repositoryId: entry.repositoryId,
                    repositoryRelativePath: entry.repositoryRelativePath,
                    workspaceRelativePath: entry.workspaceRelativePath,
                  }}
                  hunk={hunkLabel}
                  commentKey={key}
                  hasComment={comments.has(key)}
                  commentText={comments.get(key)}
                  activeCommentKey={activeCommentKey}
                  onStartComment={onStartComment}
                  onAddComment={onAddComment}
                  onRemoveComment={onRemoveComment}
                  onCancelComment={onCancelComment}
                  commentsEnabled={commentsEnabled}
                />
              );
            })}
          </div>
        ))}
    </div>
  );
}

// ─── Main Component ────────────────────────────────────────────────────────────

export function ChangesPanel({
  changes,
  isLoading,
  error,
  comments,
  onAddComment,
  onRemoveComment,
  focusedCommentKey,
  focusedFilePath = null,
  commentsEnabled = true,
  readOnly = false,
  showHeader = true,
  emptyTitle = 'Nenhuma alteração nesta conversa',
  emptyDescription = 'Quando o agente editar arquivos, o diff aparecerá aqui para você revisar.',
  freshness = null,
  repositoryIssues = [],
  promotion = null,
  showRepositoryGroups: showRepositoryGroupsProp,
}: ChangesPanelProps) {
  const [activeCommentKey, setActiveCommentKey] = useState<CommentKey | null>(null);
  const { containerRef } = useAutoScroll([changes.length]);
  const commentCount = comments.size;
  const repositoryGroups = changes.reduce<Array<{ id: string; label: string; changes: FileChangeEntry[] }>>((groups, change) => {
    const id = change.repositoryId ?? '__legacy__';
    const existing = groups.find((group) => group.id === id);
    if (existing) existing.changes.push(change);
    else groups.push({ id, label: change.repositoryRelativePath || 'Repositório', changes: [change] });
    return groups;
  }, []);
  const showRepositoryGroups =
    showRepositoryGroupsProp ?? (repositoryGroups.length > 1 || repositoryGroups.some((group) => group.id !== '__legacy__'));

  useEffect(() => {
    if (!focusedCommentKey) return;
    const escapedKey = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(focusedCommentKey) : focusedCommentKey.replace(/["\\]/gu, '\\$&');
    const row = document.querySelector<HTMLElement>(`[data-comment-key="${escapedKey}"]`);
    row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    row?.focus({ preventScroll: true });
  }, [focusedCommentKey]);

  useEffect(() => {
    if (!focusedFilePath) return;
    const escapedPath = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(focusedFilePath) : focusedFilePath.replace(/["\\]/gu, '\\$&');
    const card = document.querySelector<HTMLElement>(`[data-change-path="${escapedPath}"]`);
    card?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [focusedFilePath, changes]);

  const handleStartComment = useCallback((key: CommentKey) => {
    setActiveCommentKey(key);
  }, []);

  const handleCancelComment = useCallback(() => {
    setActiveCommentKey(null);
  }, []);

  const handleAddComment = useCallback(
    (key: CommentKey, text: string, context: ReviewCommentContext) => {
      onAddComment(key, text, context);
      setActiveCommentKey(null);
    },
    [onAddComment],
  );

  if (isLoading) {
    return (
      <div style={panelRootStyle} aria-busy="true">
        {showHeader && (
          <div style={panelHeaderStyle}>
            <span style={panelTitleStyle}>Alterações</span>
          </div>
        )}
        <div style={{ ...loadingStyle, display: 'grid', gap: 9 }}>
          <span>Carregando alterações...</span>
          {[0, 1, 2].map((item) => (
            <span
              key={item}
              aria-hidden="true"
              style={{ display: 'block', height: item === 0 ? 34 : 62, borderRadius: 7, background: 'color-mix(in oklab, var(--lk-fg) 7%, var(--lk-panel))' }}
            />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    const isGitError = error.message?.includes('git') || error.message?.includes('Not a git repository');
    return (
      <div style={panelRootStyle}>
        {showHeader && (
          <div style={panelHeaderStyle}>
            <span style={panelTitleStyle}>Alterações</span>
          </div>
        )}
        <div style={emptyWrapStyle}>
          <EmptyState
            icon="Git"
            title={isGitError ? 'Repositório git não disponível' : 'Erro ao carregar alterações'}
            description={isGitError ? 'O painel de alterações requer um projeto com repositório git inicializado.' : error.message}
            tone="error"
            density="inline"
          />
        </div>
      </div>
    );
  }

  return (
    <div style={panelRootStyle}>
      {showHeader && (
        <div style={panelHeaderStyle}>
          <span style={panelTitleStyle}>Alterações</span>
          {changes.length > 0 && <span style={badgeStyle}>{changes.length}</span>}
          {commentCount > 0 && (
            <span style={commentBadgeStyle} title={`${commentCount} comentário(s) pendente(s)`}>
              {commentCount}
            </span>
          )}
          {readOnly && <span style={integratedBadgeStyle}>Integrado</span>}
        </div>
      )}

      {promotion && <PromotionStatus promotion={promotion} />}

      {repositoryIssues.length > 0 && (
        <div role="alert" style={repositoryWarningStyle}>
          {repositoryIssues.map((repository) => (
            <div key={`${repository.repositoryRelativePath}:${repository.freshness}`}>
              <strong>{repository.repositoryRelativePath || 'Repositório'}:</strong>{' '}
              {repository.freshness === 'failed' ? repository.statusReason || 'não foi possível atualizar o diff' : 'o diff pode estar desatualizado'}
            </div>
          ))}
        </div>
      )}

      {changes.length === 0 ? (
        <div style={emptyWrapStyle}>
          <div style={cleanStateStyle} role="status">
            <div style={cleanStateIconStyle} aria-hidden="true">
              <Icon name="Git" size="sm" />
            </div>
            <h3 style={cleanStateTitleStyle}>
              {freshness === 'reconciling' ? 'Atualizando alterações…' : freshness === 'stale' ? 'Alterações desatualizadas' : emptyTitle}
            </h3>
            <p style={cleanStateDescriptionStyle}>
              {freshness === 'reconciling'
                ? 'O workspace mudou e um novo snapshot está sendo preparado.'
                : freshness === 'stale'
                  ? 'Ainda não foi possível confirmar o estado mais recente dos repositórios.'
                  : emptyDescription}
            </p>
          </div>
        </div>
      ) : (
        <section ref={containerRef} style={scrollerStyle} aria-label="Lista de alterações">
          {repositoryGroups.map((group) => (
            <div key={group.id}>
              {showRepositoryGroups && (
                <div style={repositoryHeaderStyle}>
                  <Icon name="Git" size="sm" />
                  <span title={group.label}>{group.label || '.'}</span>
                  <span style={badgeStyle}>{group.changes.length}</span>
                </div>
              )}
              {group.changes.map((entry) => (
                <FileChangeCard
                  key={`${entry.repositoryId ?? ''}:${entry.path}`}
                  entry={entry}
                  comments={comments}
                  activeCommentKey={activeCommentKey}
                  onStartComment={handleStartComment}
                  onAddComment={handleAddComment}
                  onRemoveComment={onRemoveComment}
                  onCancelComment={handleCancelComment}
                  commentsEnabled={commentsEnabled && !readOnly}
                />
              ))}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function PromotionStatus({ promotion }: { promotion: BundlePromotionStatus }) {
  const label = promotionLabel(promotion.status);
  const tone = promotionTone(promotion.status);
  return (
    <details style={promotionRootStyle} open={promotion.status === 'blocked' || promotion.status === 'failed' || promotion.status === 'conflicted'}>
      <summary style={promotionSummaryStyle}>
        <span aria-hidden="true" style={{ ...promotionDotStyle, background: tone }} />
        <span style={{ flex: 1 }}>Integração multi-repo</span>
        <span style={{ ...promotionBadgeStyle, color: tone, background: `color-mix(in oklab, ${tone} 12%, transparent)` }}>{label}</span>
      </summary>
      <div style={promotionMembersStyle}>
        {promotion.error && <p style={promotionErrorStyle}>{promotion.error}</p>}
        {promotion.members.map((member) => (
          <div key={member.repositoryId} style={promotionMemberStyle}>
            <span title={member.repositoryRelativePath} style={promotionPathStyle}>
              {member.repositoryRelativePath || '.'}
            </span>
            <span style={{ color: promotionTone(member.status), fontWeight: 600 }}>{promotionLabel(member.status)}</span>
            {member.error && <span style={promotionMemberErrorStyle}>{member.error}</span>}
          </div>
        ))}
      </div>
    </details>
  );
}

function promotionLabel(status: BundlePromotionStatus['status'] | BundlePromotionStatus['members'][number]['status']) {
  if (status === 'running') return 'Integrando';
  if (status === 'blocked') return 'Bloqueada';
  if (status === 'partial') return 'Parcial';
  if (status === 'failed') return 'Falhou';
  if (status === 'conflicted') return 'Conflito';
  if (status === 'complete') return 'Concluída';
  return 'Pendente';
}

function promotionTone(status: BundlePromotionStatus['status'] | BundlePromotionStatus['members'][number]['status']) {
  if (status === 'complete') return 'var(--lk-ok)';
  if (status === 'failed' || status === 'conflicted') return 'var(--lk-err)';
  return 'var(--lk-run)';
}

const repositoryHeaderStyle: CSSProperties = {
  position: 'sticky',
  top: 0,
  zIndex: 1,
  display: 'flex',
  alignItems: 'center',
  gap: 7,
  minHeight: 32,
  padding: '6px 14px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg-2)',
  fontSize: 11.5,
  fontWeight: 600,
};
const promotionRootStyle: CSSProperties = {
  flexShrink: 0,
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
};
const promotionSummaryStyle: CSSProperties = {
  minHeight: 36,
  padding: '7px 14px',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  color: 'var(--lk-fg-2)',
  fontSize: 11.5,
  fontWeight: 600,
  cursor: 'pointer',
};
const promotionDotStyle: CSSProperties = { width: 7, height: 7, borderRadius: 999, flexShrink: 0 };
const promotionBadgeStyle: CSSProperties = { padding: '2px 7px', borderRadius: 999, fontSize: 10.5, fontWeight: 650 };
const promotionMembersStyle: CSSProperties = { padding: '0 14px 8px 29px', display: 'grid', gap: 5 };
const promotionMemberStyle: CSSProperties = { display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0, color: 'var(--lk-fg-3)', fontSize: 10.5 };
const promotionPathStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  color: 'var(--lk-fg-2)',
  fontFamily: 'var(--lk-ff-mono)',
};
const promotionErrorStyle: CSSProperties = { margin: 0, color: 'var(--lk-err)', fontSize: 10.5 };
const promotionMemberErrorStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  maxWidth: '45%',
  color: 'var(--lk-fg-3)',
};

const repositoryWarningStyle: CSSProperties = {
  flexShrink: 0,
  display: 'grid',
  gap: 3,
  padding: '8px 12px',
  borderBottom: '1px solid color-mix(in oklab, var(--lk-warning) 35%, var(--lk-border))',
  background: 'color-mix(in oklab, var(--lk-warning) 9%, var(--lk-bg-2))',
  color: 'var(--lk-fg-2)',
  fontSize: 11,
};
