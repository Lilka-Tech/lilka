import type { CSSProperties } from 'react';
import { useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Button } from '@/client/lilka/components/atoms/Button';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { trpc } from '@/client/lilka/service';
import { GitBranch } from 'lucide-react';

const rootStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' };
const headerStyle: CSSProperties = { padding: '18px 22px 14px', borderBottom: '1px solid var(--lk-border)', display: 'flex', alignItems: 'center', gap: 10 };
const listStyle: CSSProperties = { flex: 1, overflowY: 'auto', padding: 16 };
const rowStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 6, border: '1px solid var(--lk-border)', marginBottom: 6 };

export function GitStatusView() {
  const [cwd] = useState(() => '.');

  const branchQuery = trpc.gitStatusRouter.queryCurrentBranch.useQuery({ cwd });
  const statusQuery = trpc.gitStatusRouter.queryGitStatus.useQuery({ cwd });
  const stageMutation = trpc.gitStatusRouter.stageFile.useMutation({ onSuccess: () => statusQuery.refetch() });
  const unstageMutation = trpc.gitStatusRouter.unstageFile.useMutation({ onSuccess: () => statusQuery.refetch() });

  const entries = (statusQuery.data?.entries ?? []) as Array<{
    path: string;
    indexStatus: string;
    workStatus: string;
    staged: boolean;
    unstaged: boolean;
  }>;

  const branch = (branchQuery.data as { branch?: string } | undefined)?.branch ?? '—';

  return (
    <section style={rootStyle} aria-label="Git Status">
      <header style={headerStyle}>
        <Icon name="Git" size="md" />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 16, fontWeight: 650 }}>Git Status</div>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 1 }}>
            Branch: <strong>{branch}</strong>
          </div>
        </div>
        <Button size="sm" onClick={() => statusQuery.refetch()} disabled={statusQuery.isFetching}>
          Atualizar
        </Button>
      </header>

      <div style={listStyle}>
        {statusQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12, textAlign: 'center', padding: 32 }}>Carregando…</div>}
        {!statusQuery.isLoading && entries.length === 0 && (
          <EmptyState icon={GitBranch} title="Working tree limpa" description="Nenhuma alteração detectada no diretório de trabalho." />
        )}
        {entries.map((entry) => (
          <div key={entry.path} style={rowStyle}>
            <StatusBadge indexStatus={entry.indexStatus} workStatus={entry.workStatus} />
            <span style={{ flex: 1, fontSize: 12, fontFamily: 'var(--lk-ff-mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {entry.path}
            </span>
            {entry.unstaged && !entry.staged && (
              <Button size="sm" onClick={() => stageMutation.mutate({ cwd, path: entry.path })} disabled={stageMutation.isPending}>
                Stage
              </Button>
            )}
            {entry.staged && (
              <Button size="sm" onClick={() => unstageMutation.mutate({ cwd, path: entry.path })} disabled={unstageMutation.isPending}>
                Unstage
              </Button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function StatusBadge({ indexStatus, workStatus }: { indexStatus: string; workStatus: string }) {
  const label = `${indexStatus}${workStatus}`.trim() || '??';
  const color = indexStatus === 'A' ? 'var(--lk-ok)' : workStatus === 'M' || indexStatus === 'M' ? 'var(--lk-run)' : workStatus === 'D' || indexStatus === 'D' ? 'var(--lk-err)' : 'var(--lk-fg-3)';
  return (
    <span style={{ fontSize: 11, fontFamily: 'var(--lk-ff-mono)', fontWeight: 600, color, minWidth: 22, textAlign: 'center' }}>
      {label}
    </span>
  );
}
