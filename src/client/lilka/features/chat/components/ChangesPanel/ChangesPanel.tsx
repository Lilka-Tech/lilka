import { type CSSProperties, useCallback, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { useAutoScroll } from '@/client/lilka/hooks/useAutoScroll';
import type { DiffHunk, DiffLine, FileChangeEntry, FileChangeStatus } from '@/server/lilka/conversation-changes/domain/types/file-change.types';

// ─── Comment System Types ──────────────────────────────────────────────────────

export type CommentKey = string; // format: `${filePath}:${lineNumber}`
export type CommentsMap = Map<CommentKey, string>;

export function makeCommentKey(filePath: string, lineNumber: number): CommentKey {
  return `${filePath}:${lineNumber}`;
}

// ─── Props ─────────────────────────────────────────────────────────────────────

export interface ChangesPanelProps {
  changes: FileChangeEntry[];
  isLoading: boolean;
  error: Error | null;
  comments: CommentsMap;
  onAddComment: (key: CommentKey, text: string) => void;
  onRemoveComment: (key: CommentKey) => void;
  onSubmitFeedback: () => void;
}

// ─── Styles ────────────────────────────────────────────────────────────────────

const panelRootStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  minHeight: 0,
  minWidth: 0,
  background: 'var(--lk-bg-2)',
  borderLeft: '1px solid var(--lk-border)',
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

const scrollerStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  padding: '12px 0',
  minHeight: 0,
};

const panelFooterStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: 8,
  padding: '8px 14px',
  borderTop: '1px solid var(--lk-border)',
  flexShrink: 0,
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
  width: 20,
  flexShrink: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const gutterButtonStyle: CSSProperties = {
  width: 16,
  height: 16,
  borderRadius: 999,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  color: 'var(--lk-accent)',
  fontSize: 11,
  fontWeight: 700,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  opacity: 0,
  transition: 'opacity 0.1s',
};

const commentInputContainerStyle: CSSProperties = {
  padding: '6px 14px 6px 56px',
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
  padding: '4px 14px 4px 56px',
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
  commentKey,
  hasComment,
  commentText,
  activeCommentKey,
  onStartComment,
  onAddComment,
  onRemoveComment,
  onCancelComment,
}: {
  line: DiffLine;
  filePath: string;
  commentKey: CommentKey;
  hasComment: boolean;
  commentText?: string;
  activeCommentKey: CommentKey | null;
  onStartComment: (key: CommentKey) => void;
  onAddComment: (key: CommentKey, text: string) => void;
  onRemoveComment: (key: CommentKey) => void;
  onCancelComment: () => void;
}) {
  const [draft, setDraft] = useState('');
  const isActive = activeCommentKey === commentKey;
  const lineNum = line.type === '-' ? line.oldLineNumber : line.newLineNumber;

  const rowStyle = line.type === '+' ? lineAddedStyle : line.type === '-' ? lineRemovedStyle : lineContextStyle;

  const handleSave = () => {
    if (draft.trim()) {
      onAddComment(commentKey, draft.trim());
    }
    onCancelComment();
    setDraft('');
  };

  return (
    <>
      <div
        style={rowStyle}
        className="lk-diff-line-row"
        onMouseEnter={(e) => {
          const btn = e.currentTarget.querySelector('.lk-gutter-btn') as HTMLElement | null;
          if (btn) btn.style.opacity = '1';
        }}
        onMouseLeave={(e) => {
          const btn = e.currentTarget.querySelector('.lk-gutter-btn') as HTMLElement | null;
          if (btn) btn.style.opacity = '0';
        }}
      >
        <div style={lineGutterStyle}>
          {!hasComment && (
            <button
              type="button"
              className="lk-gutter-btn"
              style={gutterButtonStyle}
              onClick={() => onStartComment(commentKey)}
              aria-label="Adicionar comentário"
            >
              +
            </button>
          )}
        </div>
        <div style={lineNumberStyle}>
          <span>{lineNum ?? ''}</span>
        </div>
        <div style={lineContentStyle}>
          <span style={{ color: line.type === '+' ? 'var(--lk-ok)' : line.type === '-' ? 'var(--lk-err)' : 'inherit' }}>
            {line.type !== ' ' ? line.type : '\u00A0'}
          </span>
          <span style={{ marginLeft: 4 }}>{line.content}</span>
        </div>
      </div>

      {hasComment && !isActive && (
        <div style={existingCommentStyle}>
          <Icon name="Chat" size="sm" style={{ flexShrink: 0, marginTop: 1, width: 12, height: 12 }} />
          <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{commentText}</span>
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
            style={commentTextareaStyle}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Adicione um comentário sobre esta alteração..."
            autoFocus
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
}: {
  entry: FileChangeEntry;
  comments: CommentsMap;
  activeCommentKey: CommentKey | null;
  onStartComment: (key: CommentKey) => void;
  onAddComment: (key: CommentKey, text: string) => void;
  onRemoveComment: (key: CommentKey) => void;
  onCancelComment: () => void;
}) {
  const [collapsed, setCollapsed] = useState(false);

  const displayPath = entry.oldPath && entry.oldPath !== entry.path ? `${entry.oldPath} → ${entry.path}` : entry.path;

  return (
    <div style={fileCardStyle}>
      <div
        style={fileHeaderStyle}
        onClick={() => setCollapsed(!collapsed)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') setCollapsed(!collapsed);
        }}
        role="button"
        tabIndex={0}
        aria-expanded={!collapsed}
      >
        <Icon name={collapsed ? 'ChevR' : 'Chev'} size="sm" style={{ width: 12, height: 12, flexShrink: 0, color: 'var(--lk-fg-3)' }} />
        <span style={filePathStyle} title={displayPath}>
          {displayPath}
        </span>
        <StatusBadge status={entry.status} />
      </div>

      {!collapsed &&
        entry.hunks.map((hunk, hunkIdx) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: hunks are stable per entry
          <div key={hunkIdx} style={hunkContainerStyle}>
            <div style={hunkHeaderStyle}>
              @@ -{hunk.oldStart},{hunk.oldCount} +{hunk.newStart},{hunk.newCount} @@
            </div>
            {hunk.lines.map((line, lineIdx) => {
              const lineNum = line.type === '-' ? line.oldLineNumber : line.newLineNumber;
              const key = makeCommentKey(entry.path, lineNum ?? lineIdx);
              return (
                <DiffLineRow
                  // biome-ignore lint/suspicious/noArrayIndexKey: lines are stable within a hunk
                  key={lineIdx}
                  line={line}
                  filePath={entry.path}
                  commentKey={key}
                  hasComment={comments.has(key)}
                  commentText={comments.get(key)}
                  activeCommentKey={activeCommentKey}
                  onStartComment={onStartComment}
                  onAddComment={onAddComment}
                  onRemoveComment={onRemoveComment}
                  onCancelComment={onCancelComment}
                />
              );
            })}
          </div>
        ))}
    </div>
  );
}

// ─── Main Component ────────────────────────────────────────────────────────────

export function ChangesPanel({ changes, isLoading, error, comments, onAddComment, onRemoveComment, onSubmitFeedback }: ChangesPanelProps) {
  const [activeCommentKey, setActiveCommentKey] = useState<CommentKey | null>(null);
  const { containerRef } = useAutoScroll([changes.length]);
  const commentCount = comments.size;

  const handleStartComment = useCallback((key: CommentKey) => {
    setActiveCommentKey(key);
  }, []);

  const handleCancelComment = useCallback(() => {
    setActiveCommentKey(null);
  }, []);

  const handleAddComment = useCallback(
    (key: CommentKey, text: string) => {
      onAddComment(key, text);
      setActiveCommentKey(null);
    },
    [onAddComment],
  );

  if (isLoading) {
    return (
      <div style={panelRootStyle}>
        <div style={panelHeaderStyle}>
          <span style={panelTitleStyle}>Alterações</span>
        </div>
        <div style={loadingStyle}>Carregando alterações...</div>
      </div>
    );
  }

  if (error) {
    const isGitError = error.message?.includes('git') || error.message?.includes('Not a git repository');
    return (
      <div style={panelRootStyle}>
        <div style={panelHeaderStyle}>
          <span style={panelTitleStyle}>Alterações</span>
        </div>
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
      <div style={panelHeaderStyle}>
        <span style={panelTitleStyle}>Alterações</span>
        {changes.length > 0 && <span style={badgeStyle}>{changes.length}</span>}
        {commentCount > 0 && (
          <span style={commentBadgeStyle} title={`${commentCount} comentário(s) pendente(s)`}>
            {commentCount}
          </span>
        )}
      </div>

      {changes.length === 0 ? (
        <div style={emptyWrapStyle}>
          <EmptyState icon="Git" title="Nenhuma alteração detectada" description="Alterações feitas pelo agente aparecerão aqui." density="inline" />
        </div>
      ) : (
        <section ref={containerRef} style={scrollerStyle} aria-label="Lista de alterações">
          {changes.map((entry) => (
            <FileChangeCard
              key={entry.path}
              entry={entry}
              comments={comments}
              activeCommentKey={activeCommentKey}
              onStartComment={handleStartComment}
              onAddComment={handleAddComment}
              onRemoveComment={onRemoveComment}
              onCancelComment={handleCancelComment}
            />
          ))}
        </section>
      )}

      {commentCount > 0 && (
        <div style={panelFooterStyle}>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Send" size="sm" />} onClick={onSubmitFeedback}>
            Enviar feedback ({commentCount})
          </Button>
        </div>
      )}
    </div>
  );
}
