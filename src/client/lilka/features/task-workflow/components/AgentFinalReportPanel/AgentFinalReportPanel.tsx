import { type CSSProperties, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { buildMarkdownComponents } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';
import { trpc } from '@/client/lilka/service';
import { TaskRevisionReviewStatus } from '@/server/lilka/workspace-lineages/domain/enums/workspace-lineage.enum';

export interface AgentFinalReportPanelProps {
  report: string;
  worktreeBranch?: string | null;
  worktreeHeadSha?: string | null;
  worktreePersistedAt?: string | Date | null;
  worktreeCompletionAction?: 'none' | 'merge_local' | 'open_pr' | null;
  taskId?: string | null;
  emptyWhenMissing?: boolean;
}

const panelStyle: CSSProperties = {
  padding: 12,
  border: '1px solid color-mix(in oklab, var(--lk-accent) 30%, var(--lk-border))',
  borderRadius: 8,
  background: 'color-mix(in oklab, var(--lk-accent) 6%, var(--lk-bg-2))',
};

const badgeRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  flexWrap: 'wrap',
  marginBottom: 10,
};

const badgeStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  padding: '2px 8px',
  borderRadius: 999,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  fontSize: 10.5,
  fontFamily: 'var(--lk-ff-mono)',
  color: 'var(--lk-fg-2)',
};

const markdownBodyStyle: CSSProperties = {
  fontSize: 12.5,
  lineHeight: 1.55,
  color: 'var(--lk-fg)',
  overflowWrap: 'anywhere',
};

function shortSha(sha: string): string {
  const trimmed = sha.trim();
  return trimmed.length > 8 ? trimmed.slice(0, 8) : trimmed;
}

function formatPersistedAt(value: string | Date): string | null {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function completionActionLabel(action: 'none' | 'merge_local' | 'open_pr'): string {
  if (action === 'merge_local') return 'Merge local';
  if (action === 'open_pr') return 'Abrir PR';
  return 'Manter branch';
}

const reviewStatusLabels = {
  unreviewed: 'Sem revisão',
  approved: 'Aprovada',
  rejected: 'Rejeitada',
  promoted: 'Promovida',
} as const;

export function AgentFinalReportPanel({
  report,
  worktreeBranch,
  worktreeHeadSha,
  worktreePersistedAt,
  worktreeCompletionAction,
  taskId,
  emptyWhenMissing = false,
}: AgentFinalReportPanelProps) {
  const utils = trpc.useUtils();
  const revisionQuery = trpc.workspaceLineageRouter.queryRevisionByTask.useQuery({ taskId: taskId ?? '' }, { enabled: Boolean(taskId), staleTime: 10_000 });
  const refreshRevision = () => utils.workspaceLineageRouter.queryRevisionByTask.invalidate({ taskId: taskId ?? '' });
  const reviewRevision = trpc.workspaceLineageRouter.reviewRevision.useMutation({ onSuccess: refreshRevision });
  const promoteRevision = trpc.workspaceLineageRouter.promoteRevision.useMutation({ onSuccess: refreshRevision });
  const markdownComponents = useMemo(() => buildMarkdownComponents(false), []);
  const hasReport = Boolean(report?.trim());
  const persistedLabel = worktreePersistedAt ? formatPersistedAt(worktreePersistedAt) : null;
  const revision = revisionQuery.data?.revision;
  const lineage = revisionQuery.data?.lineage;
  const mutationError = reviewRevision.error?.message ?? promoteRevision.error?.message ?? revision?.promotionError ?? null;

  if (!hasReport && !emptyWhenMissing) return null;

  return (
    <div style={panelStyle}>
      <div
        style={{
          fontSize: 10,
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: 0.3,
          color: 'var(--lk-accent)',
          marginBottom: 8,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        <Icon name="File" size="sm" />
        Status final do agente
      </div>

      {(worktreeBranch || worktreeHeadSha || persistedLabel || worktreeCompletionAction) && (
        <div style={badgeRowStyle}>
          {worktreeBranch && (
            <span style={badgeStyle}>
              <Icon name="Git" size="sm" />
              {worktreeBranch}
            </span>
          )}
          {worktreeHeadSha && <span style={badgeStyle}>{shortSha(worktreeHeadSha)}</span>}
          {persistedLabel && <span style={badgeStyle}>Persistido {persistedLabel}</span>}
          {worktreeCompletionAction && worktreeCompletionAction !== 'none' && <span style={badgeStyle}>{completionActionLabel(worktreeCompletionAction)}</span>}
        </div>
      )}

      {revision && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 6,
            padding: '8px 0 10px',
            marginBottom: 10,
            borderBottom: '1px solid var(--lk-divider)',
          }}
        >
          <span style={badgeStyle}>Revisão {shortSha(revision.id)}</span>
          <span style={badgeStyle}>{reviewStatusLabels[revision.reviewStatus]}</span>
          {lineage && <span style={badgeStyle}>Destino {lineage.destinationBranch}</span>}
          <span style={{ flex: 1 }} />
          {revision.reviewStatus !== 'promoted' && (
            <>
              <Button
                size="sm"
                disabled={reviewRevision.isPending || promoteRevision.isPending}
                onClick={() => reviewRevision.mutate({ revisionId: revision.id, status: TaskRevisionReviewStatus.REJECTED })}
              >
                Rejeitar revisão
              </Button>
              <Button
                size="sm"
                variant={revision.reviewStatus === 'approved' ? 'default' : 'primary'}
                disabled={reviewRevision.isPending || promoteRevision.isPending}
                onClick={() => reviewRevision.mutate({ revisionId: revision.id, status: TaskRevisionReviewStatus.APPROVED })}
              >
                Aprovar revisão
              </Button>
              {revision.reviewStatus === 'approved' && (
                <Button size="sm" variant="accent" disabled={promoteRevision.isPending} onClick={() => promoteRevision.mutate({ revisionId: revision.id })}>
                  {promoteRevision.isPending ? 'Promovendo...' : 'Promover revisão'}
                </Button>
              )}
            </>
          )}
          {mutationError && (
            <div role="status" aria-live="polite" style={{ flexBasis: '100%', fontSize: 11.5, lineHeight: 1.45, color: 'var(--lk-err)' }}>
              {mutationError}
            </div>
          )}
        </div>
      )}

      {hasReport ? (
        <div style={markdownBodyStyle}>
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
            {report}
          </ReactMarkdown>
        </div>
      ) : (
        <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>Nenhum relatório final foi gerado para esta execução.</div>
      )}
    </div>
  );
}
