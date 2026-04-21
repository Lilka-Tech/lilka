import { useProject } from '@client/lilka/features/code/contexts/ProjectContext';
import { type CSSProperties, useCallback, useMemo } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { trpc } from '@/client/lilka/service';

const asideStyle: CSSProperties = {
  width: 260,
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderRight: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
};

const headerStyle: CSSProperties = {
  padding: '10px 12px',
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  fontSize: 11,
  fontWeight: 600,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.6,
};

const listStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  padding: '6px 0',
};

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: '4px 12px',
  fontSize: 12,
  fontFamily: 'var(--lk-ff-mono)',
  color: 'var(--lk-fg)',
};

function badgeFor(code: string): { label: string; color: string } {
  const c = code.trim() || '?';
  if (c === 'M') return { label: 'M', color: 'var(--lk-warn)' };
  if (c === 'A') return { label: 'A', color: 'var(--lk-ok)' };
  if (c === 'D') return { label: 'D', color: 'var(--lk-err)' };
  if (c === 'R') return { label: 'R', color: 'var(--lk-accent)' };
  if (c === '?') return { label: 'U', color: 'var(--lk-fg-3)' };
  return { label: c, color: 'var(--lk-fg-3)' };
}

function sectionTitle(_text: string): CSSProperties {
  return {
    padding: '6px 12px 2px',
    fontSize: 10,
    color: 'var(--lk-fg-4)',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  };
}

export function CodeSourceControl() {
  const { projectRoot } = useProject();
  const { toast, showError, hideToast } = useToast();

  const statusQuery = trpc.gitRouter.status.useQuery({ cwd: projectRoot }, { enabled: !!projectRoot, refetchInterval: 5000 });
  const stageMutation = trpc.gitRouter.stageFile.useMutation({
    onError: (err) => showError(`Falha ao stagear: ${err.message}`),
  });
  const unstageMutation = trpc.gitRouter.unstageFile.useMutation({
    onError: (err) => showError(`Falha ao unstagear: ${err.message}`),
  });
  const utils = trpc.useUtils();

  const entries = statusQuery.data?.entries ?? [];

  const { staged, unstaged } = useMemo(() => {
    const s = entries.filter((e) => e.staged);
    const u = entries.filter((e) => e.unstaged || (!e.staged && e.indexStatus === '?'));
    return { staged: s, unstaged: u };
  }, [entries]);

  const invalidate = useCallback(() => {
    void utils.gitRouter.status.invalidate({ cwd: projectRoot });
  }, [utils, projectRoot]);

  const handleStage = useCallback(
    (path: string) => {
      if (!projectRoot) return;
      stageMutation.mutate({ cwd: projectRoot, path }, { onSuccess: invalidate });
    },
    [projectRoot, stageMutation, invalidate],
  );

  const handleUnstage = useCallback(
    (path: string) => {
      if (!projectRoot) return;
      unstageMutation.mutate({ cwd: projectRoot, path }, { onSuccess: invalidate });
    },
    [projectRoot, unstageMutation, invalidate],
  );

  const isEmpty = !statusQuery.isLoading && entries.length === 0;

  return (
    <aside style={asideStyle} aria-label="Source control">
      <div style={headerStyle}>
        <Icon name="Git" size="sm" />
        <span>Source Control</span>
        <div style={{ flex: 1 }} />
        <button
          type="button"
          className="lk-btn lk-ghost lk-sm lk-icon"
          aria-label="Refresh status"
          title="Refresh"
          onClick={invalidate}
          style={{ width: 22, height: 22 }}
        >
          <Icon name="Refresh" size="sm" />
        </button>
      </div>

      <div style={listStyle}>
        {statusQuery.isLoading && <div style={{ padding: '12px', fontSize: 11, color: 'var(--lk-fg-3)' }}>Carregando…</div>}
        {statusQuery.error && <div style={{ padding: '12px', fontSize: 11, color: 'var(--lk-err)' }}>Falha ao ler git status. A pasta é um repo?</div>}
        {isEmpty && !statusQuery.error && <div style={{ padding: '12px', fontSize: 11, color: 'var(--lk-fg-3)' }}>Working tree limpo.</div>}

        {staged.length > 0 && (
          <>
            <div style={sectionTitle('Staged')}>Staged ({staged.length})</div>
            {staged.map((e) => {
              const b = badgeFor(e.indexStatus);
              return (
                <div key={`s-${e.path}`} style={rowStyle} title={e.path}>
                  <span
                    style={{
                      minWidth: 14,
                      textAlign: 'center',
                      fontSize: 10,
                      fontWeight: 700,
                      color: b.color,
                      padding: '1px 4px',
                      border: `1px solid ${b.color}`,
                      borderRadius: 3,
                    }}
                  >
                    {b.label}
                  </span>
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 11.5 }}>{e.path}</span>
                  <button
                    type="button"
                    className="lk-btn lk-ghost lk-sm"
                    onClick={() => handleUnstage(e.path)}
                    disabled={unstageMutation.isPending}
                    title="Unstage"
                    style={{ fontSize: 10, height: 20, padding: '0 6px' }}
                  >
                    Unstage
                  </button>
                </div>
              );
            })}
          </>
        )}

        {unstaged.length > 0 && (
          <>
            <div style={sectionTitle('Changes')}>Changes ({unstaged.length})</div>
            {unstaged.map((e) => {
              const code = e.indexStatus === '?' ? '?' : e.workStatus;
              const b = badgeFor(code);
              return (
                <div key={`u-${e.path}`} style={rowStyle} title={e.path}>
                  <span
                    style={{
                      minWidth: 14,
                      textAlign: 'center',
                      fontSize: 10,
                      fontWeight: 700,
                      color: b.color,
                      padding: '1px 4px',
                      border: `1px solid ${b.color}`,
                      borderRadius: 3,
                    }}
                  >
                    {b.label}
                  </span>
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 11.5 }}>{e.path}</span>
                  <button
                    type="button"
                    className="lk-btn lk-ghost lk-sm"
                    onClick={() => handleStage(e.path)}
                    disabled={stageMutation.isPending}
                    title="Stage"
                    style={{ fontSize: 10, height: 20, padding: '0 6px' }}
                  >
                    Stage
                  </button>
                </div>
              );
            })}
          </>
        )}
      </div>
      <ToastRenderer toast={toast} hideToast={hideToast} />
    </aside>
  );
}
