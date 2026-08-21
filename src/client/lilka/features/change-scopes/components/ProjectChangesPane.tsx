import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ChangesPanel } from '@/client/lilka/features/chat/components/ChangesPanel/ChangesPanel';
import { trpc } from '@/client/lilka/service';
import { useProjectChanges } from '../hooks/useProjectChanges';

type ScopeSummary = NonNullable<ReturnType<typeof useProjectChanges>['data']>['scopes'][number];

export function ProjectChangesPane({ projectId, selectedTaskId }: { projectId: string; selectedTaskId?: string | null }) {
  const index = useProjectChanges(projectId);
  const scopes = index.data?.scopes ?? [];
  const preferredScope = useMemo(
    () => (selectedTaskId ? scopes.find((scope) => scope.owner.kind === 'agency_task' && scope.owner.taskId === selectedTaskId) : null),
    [scopes, selectedTaskId],
  );
  const [selectedScopeId, setSelectedScopeId] = useState<string | null>(null);
  const selected = scopes.find((scope) => scope.id === selectedScopeId) ?? preferredScope ?? scopes[0] ?? null;

  useEffect(() => {
    if (selectedScopeId && !scopes.some((scope) => scope.id === selectedScopeId)) setSelectedScopeId(null);
  }, [scopes, selectedScopeId]);

  const diff = trpc.changeScopeRouter.queryChangeScopeDiff.useQuery({ scopeId: selected?.id ?? '' }, { enabled: Boolean(selected?.id), staleTime: 1_000 });
  const promotion = trpc.workspaceLineageRouter.queryTaskBundlePromotion.useQuery(
    { taskId: selected?.owner.kind === 'agency_task' ? selected.owner.taskId : '' },
    { enabled: selected?.owner.kind === 'agency_task', staleTime: 1_000, refetchInterval: selected?.owner.kind === 'agency_task' ? 5_000 : false },
  );
  const integrate = trpc.changeScopeRouter.integrateNow.useMutation({ onSuccess: () => index.refetch() });
  const defer = trpc.changeScopeRouter.deferIntegration.useMutation({ onSuccess: () => index.refetch() });
  const totalFiles = scopes.reduce((total, scope) => total + scope.fileCount, 0);
  const activeAgents = new Set(scopes.flatMap((scope) => scope.activeAgents.map((agent) => agent.agentId))).size;
  const conflicts = scopes.filter((scope) => scope.status === 'conflicted').length;

  return (
    <section aria-label="Alterações do projeto" style={rootStyle}>
      <header style={headerStyle}>
        <div style={{ minWidth: 0 }}>
          <h2 style={titleStyle}>Alterações do projeto</h2>
          <p style={summaryStyle}>
            {scopes.length} {scopes.length === 1 ? 'grupo' : 'grupos'} · {totalFiles} {totalFiles === 1 ? 'arquivo' : 'arquivos'}
            {activeAgents > 0 ? ` · ${activeAgents} ${activeAgents === 1 ? 'agente ativo' : 'agentes ativos'}` : ''}
          </p>
        </div>
        {conflicts > 0 && <span style={conflictBadgeStyle}>{conflicts} com conflito</span>}
      </header>

      <div style={contentStyle}>
        <nav aria-label="Grupos de alterações" style={scopeListStyle}>
          {index.isLoading && <div style={messageStyle}>Carregando alterações…</div>}
          {index.error && <div style={{ ...messageStyle, color: 'var(--lk-err)' }}>Não foi possível atualizar o projeto.</div>}
          {!index.isLoading && !index.error && scopes.length === 0 && (
            <div style={emptyStyle}>
              <Icon name="Git" size="lg" />
              <strong>Nenhuma alteração de agente</strong>
              <span>As mudanças de tasks e agentes aparecerão aqui assim que forem produzidas.</span>
            </div>
          )}
          {scopes.map((scope) => (
            <ScopeRow key={scope.id} scope={scope} selected={selected?.id === scope.id} onSelect={() => setSelectedScopeId(scope.id)} />
          ))}
        </nav>
        {selected && (
          <div style={diffStyle}>
            <div style={scopeHeaderStyle}>
              <div style={{ minWidth: 0 }}>
                <strong style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selected.label}</strong>
                <span style={scopeMetaStyle}>{freshnessLabel(selected.freshness)}</span>
              </div>
              <span style={freshnessStyle(selected.freshness)}>{selected.freshness === 'live' ? 'Atualizado' : freshnessLabel(selected.freshness)}</span>
            </div>
            {selected.owner.kind === 'agency_task' && selected.fileCount > 0 && (
              <div style={actionBarStyle}>
                {selected.pendingFeedback && <span style={blockedTextStyle}>Integração pausada enquanto há feedback pendente.</span>}
                {!selected.pendingFeedback && selected.activeAgents.length > 0 && (
                  <span style={blockedTextStyle}>Aguardando os agentes da task terminarem.</span>
                )}
                <span style={{ flex: 1 }} />
                <Button size="sm" variant="ghost" disabled={defer.isPending || integrate.isPending} onClick={() => defer.mutate({ scopeId: selected.id })}>
                  Integrar depois
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={selected.pendingFeedback || selected.activeAgents.length > 0 || defer.isPending || integrate.isPending}
                  onClick={() => integrate.mutate({ scopeId: selected.id })}
                >
                  {integrate.isPending ? 'Integrando…' : 'Integrar agora'}
                </Button>
              </div>
            )}
            {integrate.error && <div style={errorBannerStyle}>{integrate.error.message}</div>}
            <ChangesPanel
              changes={diff.data?.changes ?? []}
              isLoading={diff.isLoading}
              error={diff.error instanceof Error ? diff.error : diff.error ? new Error(String(diff.error)) : null}
              comments={new Map()}
              onAddComment={() => undefined}
              onRemoveComment={() => undefined}
              commentsEnabled={false}
              showHeader={false}
              emptyTitle="Nenhuma alteração neste grupo"
              emptyDescription="O scope está ativo, mas seu snapshot atual não contém mudanças em arquivos."
              freshness={diff.data?.freshness ?? selected.freshness}
              repositoryIssues={(diff.data?.repositories ?? []).filter(
                (repository): repository is typeof repository & { freshness: 'stale' | 'failed' } =>
                  repository.freshness === 'stale' || repository.freshness === 'failed',
              )}
              promotion={promotion.data ?? null}
            />
          </div>
        )}
      </div>
    </section>
  );
}

function ScopeRow({ scope, selected, onSelect }: { scope: ScopeSummary; selected: boolean; onSelect: () => void }) {
  const isTask = scope.owner.kind === 'agency_task';
  return (
    <button type="button" onClick={onSelect} aria-pressed={selected} style={{ ...scopeRowStyle, ...(selected ? selectedScopeRowStyle : {}) }}>
      <span style={scopeIconStyle}>
        <Icon name={isTask ? 'Check' : 'User'} size="sm" />
      </span>
      <span style={{ minWidth: 0, flex: 1 }}>
        <span style={scopeLabelStyle}>{scope.label}</span>
        <span style={scopeMetaStyle}>
          {isTask ? 'Task' : 'Agente'} · {scope.fileCount} {scope.fileCount === 1 ? 'arquivo' : 'arquivos'}
        </span>
      </span>
      {scope.activeAgents.length > 0 && <span style={runningDotStyle} role="status" aria-label="Em execução" />}
    </button>
  );
}

function freshnessLabel(freshness: ScopeSummary['freshness']) {
  if (freshness === 'reconciling') return 'Reconciliando';
  if (freshness === 'stale') return 'Desatualizado';
  if (freshness === 'failed') return 'Falha ao atualizar';
  return 'Atualizado';
}

function freshnessStyle(freshness: ScopeSummary['freshness']): CSSProperties {
  const tone = freshness === 'live' ? 'var(--lk-ok)' : freshness === 'failed' ? 'var(--lk-err)' : 'var(--lk-run)';
  return {
    flexShrink: 0,
    padding: '2px 7px',
    borderRadius: 999,
    background: `color-mix(in oklab, ${tone} 12%, transparent)`,
    color: tone,
    fontSize: 10.5,
    fontWeight: 650,
  };
}

const rootStyle: CSSProperties = {
  width: 'min(720px, 48vw)',
  minWidth: 360,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-panel)',
};
const headerStyle: CSSProperties = {
  minHeight: 58,
  padding: '10px 14px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  borderBottom: '1px solid var(--lk-border)',
};
const titleStyle: CSSProperties = { margin: 0, color: 'var(--lk-fg)', fontSize: 14, fontWeight: 650 };
const summaryStyle: CSSProperties = { margin: '3px 0 0', color: 'var(--lk-fg-3)', fontSize: 11.5 };
const conflictBadgeStyle: CSSProperties = {
  padding: '2px 7px',
  borderRadius: 999,
  background: 'color-mix(in oklab, var(--lk-err) 12%, transparent)',
  color: 'var(--lk-err)',
  fontSize: 10.5,
  fontWeight: 650,
};
const contentStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex' };
const scopeListStyle: CSSProperties = {
  width: 250,
  minWidth: 210,
  overflowY: 'auto',
  padding: 8,
  borderRight: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
};
const scopeRowStyle: CSSProperties = {
  width: '100%',
  minHeight: 52,
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '7px 8px',
  border: '1px solid transparent',
  borderRadius: 8,
  background: 'transparent',
  color: 'var(--lk-fg)',
  textAlign: 'left',
  cursor: 'pointer',
};
const selectedScopeRowStyle: CSSProperties = {
  background: 'var(--lk-accent-soft)',
  borderColor: 'color-mix(in oklab, var(--lk-accent) 32%, var(--lk-border))',
};
const scopeIconStyle: CSSProperties = {
  width: 28,
  height: 28,
  flexShrink: 0,
  display: 'grid',
  placeItems: 'center',
  borderRadius: 7,
  background: 'var(--lk-bg-3)',
  color: 'var(--lk-fg-2)',
};
const scopeLabelStyle: CSSProperties = {
  display: 'block',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  fontSize: 12.5,
  fontWeight: 600,
};
const scopeMetaStyle: CSSProperties = { display: 'block', marginTop: 2, color: 'var(--lk-fg-3)', fontSize: 10.5 };
const runningDotStyle: CSSProperties = { width: 7, height: 7, borderRadius: 999, background: 'var(--lk-run)', flexShrink: 0 };
const diffStyle: CSSProperties = { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' };
const scopeHeaderStyle: CSSProperties = {
  minHeight: 48,
  padding: '8px 12px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 10,
  borderBottom: '1px solid var(--lk-border)',
};
const actionBarStyle: CSSProperties = {
  minHeight: 42,
  padding: '6px 12px',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
};
const blockedTextStyle: CSSProperties = { color: 'var(--lk-fg-3)', fontSize: 11 };
const errorBannerStyle: CSSProperties = {
  padding: '7px 12px',
  color: 'var(--lk-err)',
  background: 'color-mix(in oklab, var(--lk-err) 8%, transparent)',
  borderBottom: '1px solid color-mix(in oklab, var(--lk-err) 20%, var(--lk-border))',
  fontSize: 11,
};
const messageStyle: CSSProperties = { padding: 12, color: 'var(--lk-fg-3)', fontSize: 12 };
const emptyStyle: CSSProperties = {
  minHeight: 180,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 7,
  padding: 20,
  textAlign: 'center',
  color: 'var(--lk-fg-3)',
  fontSize: 11.5,
  lineHeight: 1.5,
};
