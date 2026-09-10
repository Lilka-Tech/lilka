import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { historyEvidenceStatus } from '../historyEvidenceStatus';
import { historyPersonalCacheHash } from '../historyPersonalCache';
import { historyResidualStatus } from '../historyResidualStatus';

const states: Record<string, string> = {
  pending: uiText('components.pending.87d9a8'),
  'local-removed': uiText('memories.local.files.removed.e9716b'),
  'provider-pending': uiText('memories.providers.or.verification.pending.e04382'),
  completed: uiText('components.processing.ended.9e77a2'),
  unknown: uiText('components.uncertain.outcome.3f9d30'),
  'logical-removed': uiText('memories.removed.from.active.index.7e7a06'),
  verified: uiText('components.verified.28bd2a'),
  reassessed: uiText('components.rechecked.with.provider.5b2e4c'),
};

export function HistoryDeletionPanel({
  sources,
  editable,
  onChanged,
}: {
  sources: Array<{ id: string; localDate: string; kind: string; state: string }>;
  editable: boolean;
  onChanged: () => void;
}) {
  const { user, isLoading: authLoading } = useAuth();
  const accountKey = historyPersonalCacheHash(user)([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [accepted, setAccepted] = useState(false);
  const [modelsAccepted, setModelsAccepted] = useState(false);
  const [offset, setOffset] = useState(0);
  const sourceKey = sources.map((source) => `${source.id}:${source.state}`).join('|');
  // biome-ignore lint/correctness/useExhaustiveDependencies: These keys intentionally reset or refresh state when the owning context changes.
  useEffect(() => {
    setSelected([]);
    setAccepted(false);
    setModelsAccepted(false);
    setOffset(0);
  }, [sourceKey, accountKey]);
  const utils = trpc.useUtils();
  const operations = trpc.historyDeletionRouter.list.useQuery(
    { offset },
    { enabled: !authLoading, queryKeyHashFn: historyPersonalCacheHash(user), gcTime: 0, staleTime: 0, refetchInterval: 15000 },
  );
  const operationKey = JSON.stringify(
    operations.data?.items.map((operation) => [
      operation.id,
      operation.providers.map((provider) => [provider.operationId, provider.action, provider.state, provider.reassessmentBatchId]),
    ]) ?? [],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: These keys intentionally reset or refresh state when the owning context changes.
  useEffect(() => {
    setModelsAccepted(false);
  }, [operationKey, sourceKey, editable]);
  const refresh = () => {
    void operations.refetch();
    void utils.historyRouter.readSource.invalidate();
    onChanged();
  };
  const resume = trpc.historyDeletionRouter.resume.useMutation({ onSettled: refresh });
  const reassess = trpc.historyDeletionRouter.reassess.useMutation({ onSettled: refresh });
  const request = trpc.historyDeletionRouter.request.useMutation({
    onSuccess: (operation) => {
      setSelected([]);
      setAccepted(false);
      setOffset(0);
      refresh();
      resume.mutate({ id: operation.id });
    },
  });
  const busy = request.isPending || resume.isPending || reassess.isPending;
  return (
    <details style={{ marginTop: 12 }}>
      <summary>{uiText('memories.deletion.and.forgetting.e4a7ad')}</summary>
      <p style={{ fontSize: 12 }}>{uiText('memories.the.request.blocks.selected.sources.and.removes.chronicles.that.127f0c')}</p>
      {editable && (
        <>
          {sources
            .filter((source) => source.state !== 'deleted')
            .map((source) => (
              <label key={source.id} style={{ display: 'block', fontSize: 12 }}>
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={selected.includes(source.id)}
                  onChange={(event) => {
                    setSelected((previous) => (event.target.checked ? [...previous, source.id] : previous.filter((id) => id !== source.id)));
                    setAccepted(false);
                  }}
                />{' '}
                {source.localDate} · {source.kind} · {historyEvidenceStatus(source.state).label} · {source.id}
              </label>
            ))}
          <label style={{ display: 'block', fontSize: 12, marginTop: 8 }}>
            <input type="checkbox" disabled={busy || !selected.length} checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
            {uiText('memories.i.confirm.deletion.of.8ff520')} {selected.length}{' '}
            {uiText('memories.source.s.and.understand.that.complete.forgetting.may.remain.fcd8a1')}
          </label>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy || !accepted || !selected.length}
            onClick={() => request.mutate({ sourceIds: selected, acknowledgeIncompleteErasure: true })}
          >
            {uiText('memories.request.deletion.of.selected.sources.42183d')}
          </Button>
        </>
      )}
      {editable && (
        <label style={{ display: 'block', fontSize: 12, marginTop: 8 }}>
          <input type="checkbox" disabled={busy} checked={modelsAccepted} onChange={(event) => setModelsAccepted(event.target.checked)} />

          {uiText('memories.i.authorize.sending.the.current.contents.of.the.memory.934bab')}
        </label>
      )}
      {reassess.isPending && <InlineStatus tone="info">{uiText('memories.reevaluation.is.running.the.result.will.also.be.recorded.daf8fb')}</InlineStatus>}
      {reassess.data && (
        <div style={{ fontSize: 12 }}>
          {uiText('memories.reevaluation.batch.f0f7e7')} {reassess.data.batchId} · {reassess.data.processed}{' '}
          {uiText('memories.source.s.processed.view.status.and.runs.in.the.962514')}
        </div>
      )}
      {operations.data?.items.map((operation) => (
        <article key={operation.id} style={{ marginTop: 10, fontSize: 12 }}>
          <div>
            {new Date(operation.createdAt).toLocaleString(UI_LOCALE)} · {operation.sourceCount} {uiText('components.sources.56c2f6')} {states[operation.state]}
          </div>
          <div>{uiText('memories.complete.erasure.has.not.been.verified.ea765c')}</div>
          {operation.executionCleanup && (
            <div>
              {uiText('memories.execution.artifact.cleanup.7c9887')}{' '}
              {operation.executionCleanup.state === 'processed'
                ? uiText('components.current.stages.processed.4746a6')
                : operation.executionCleanup.state === 'waiting'
                  ? uiText('memories.waiting.for.execution.to.finish.or.references.to.be.d64852')
                  : uiText('console.pending.76603d')}
              {uiText('memories.content.cleaned.in.ae65ce')} {operation.executionCleanup.checkpoints} checkpoints, {operation.executionCleanup.snapshots}{' '}
              snapshots, {operation.executionCleanup.messages} {uiText('memories.messages.5632cf')} {operation.executionCleanup.responses}{' '}
              {uiText('components.response.batches.8e81ab')} {operation.executionCleanup.events} {uiText('components.events.a1aadd')}{' '}
              {operation.executionCleanup.tasks} {uiText('memories.task.contents.and.d9a446')} {operation.executionCleanup.modelCalls}{' '}
              {uiText('memories.model.call.metadata.these.counts.do.not.prove.removal.381e88')}
            </div>
          )}
          {operation.providers.map((provider, index) => (
            <div key={index}>
              {provider.backend} ·{' '}
              {provider.action === 'reassess' && provider.state === 'pending' ? uiText('memories.reevaluation.required.7f5b03') : states[provider.state]}
              {' · '}
              {historyResidualStatus(provider.residuals)}
              {provider.checkpointEvidence && (
                <span>
                  {' · '}
                  {uiText('memories.residue.observed.in.checkpoint.e27091')} {provider.checkpointEvidence.checkpoint}
                  {uiText('components.on.934706')}
                  {new Date(provider.checkpointEvidence.inspectedAt).toLocaleString(UI_LOCALE)}
                  {' · '}
                  {uiText('components.partial.coverage.679b92')} {provider.checkpointEvidence.commits} {uiText('components.commits.and.07e0f5')}{' '}
                  {provider.checkpointEvidence.objects} {uiText('components.objects.b1038f')}
                </span>
              )}
              {provider.reassessmentBatchId && (
                <span>
                  {' · '}
                  {uiText('components.batch.a4a0fc')} {provider.reassessmentBatchId}
                </span>
              )}
              {provider.errorCode === 'SQL_CLEANUP_PENDING' && (
                <span>
                  {' · '}
                  {uiText('memories.sql.cleanup.for.this.record.is.pending.retry.requires.69c7c2')}
                </span>
              )}
              {provider.walCleanup && (
                <span>
                  {' · '}
                  {uiText('components.audit.wal.243a83')}{' '}
                  {provider.walCleanup.state === 'verified'
                    ? uiText('memories.selected.records.removed.other.copies.unverified.e930c2')
                    : uiText('memories.cleanup.awaiting.reconciliation.0ea768')}
                </span>
              )}
              {provider.sqlCleanup && (
                <span>
                  {' · '}
                  {uiText('memories.selected.sql.versions.182ccf')} {provider.sqlCleanup.selectedVersions}
                  {' · '}
                  {provider.sqlCleanup.state === 'processed'
                    ? uiText('memories.sql.cleanup.confirmed.git.and.other.copies.unverified.0bb87d')
                    : uiText('memories.sql.publication.awaiting.reconciliation.4d87ec')}
                  {provider.sqlCleanup.processedAt && (
                    <>
                      {' '}
                      {uiText('components.on.934706')} {new Date(provider.sqlCleanup.processedAt).toLocaleString(UI_LOCALE)}
                    </>
                  )}
                  .
                </span>
              )}
              {editable && provider.action === 'reassess' && provider.state === 'pending' && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy || !modelsAccepted}
                  onClick={() => reassess.mutate({ id: operation.id, operationId: provider.operationId, acknowledgeModelProcessing: true })}
                >
                  {uiText('memories.reevaluate.with.the.agency.c997f2')}
                </Button>
              )}
            </div>
          ))}
          {operation.errorCode && (
            <InlineStatus tone="error">
              {operation.errorCode === 'SQL_CLEANUP_PENDING'
                ? uiText('memories.sql.cleanup.remains.pending.resumption.will.check.persisted.state.717137')
                : uiText('memories.the.operation.requires.a.retry.or.reconciliation.1a5906')}
            </InlineStatus>
          )}
          {editable && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => resume.mutate({ id: operation.id })}>
              {uiText('memories.verify.and.resume.deletion.99b2d6')}
            </Button>
          )}
        </article>
      ))}
      <Button size="sm" variant="ghost" disabled={offset === 0 || operations.isFetching} onClick={() => setOffset(Math.max(0, offset - 50))}>
        {uiText('memories.previous.deletions.033ce2')}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={operations.data?.nextOffset == null || operations.isFetching}
        onClick={() => {
          if (operations.data?.nextOffset != null) setOffset(operations.data.nextOffset);
        }}
      >
        {uiText('memories.more.deletions.0d96c8')}
      </Button>
      {(request.error || resume.error || reassess.error || operations.error) && (
        <InlineStatus tone="error">{uiText('memories.could.not.complete.this.step.check.persisted.state.before.05a49d')}</InlineStatus>
      )}
    </details>
  );
}
