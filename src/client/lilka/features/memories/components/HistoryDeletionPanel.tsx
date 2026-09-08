import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { trpc } from '@/client/lilka/service';
import { historyEvidenceStatus } from '../historyEvidenceStatus';
import { historyPersonalCacheHash } from '../historyPersonalCache';
import { historyResidualStatus } from '../historyResidualStatus';

const states: Record<string, string> = {
  pending: 'Pendente',
  'local-removed': 'Arquivos locais removidos',
  'provider-pending': 'Provedores ou verificação pendentes',
  completed: 'Processamento encerrado',
  unknown: 'Resultado incerto',
  'logical-removed': 'Removido do índice ativo',
  verified: 'Verificado',
  reassessed: 'Reavaliado no provedor',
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
      <summary>Exclusão e esquecimento</summary>
      <p style={{ fontSize: 12 }}>
        A solicitação bloqueia as fontes selecionadas e remove Chronicles que dependem delas. Memórias com outras fontes precisam ser reavaliadas. Remover do
        índice ativo não prova apagamento de versões, checkpoints ou cópias residuais.
      </p>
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
            Confirmo a exclusão de {selected.length} fonte(s) e entendo que o esquecimento completo ainda pode permanecer pendente.
          </label>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy || !accepted || !selected.length}
            onClick={() => request.mutate({ sourceIds: selected, acknowledgeIncompleteErasure: true })}
          >
            Solicitar exclusão das fontes selecionadas
          </Button>
        </>
      )}
      {editable && (
        <label style={{ display: 'block', fontSize: 12, marginTop: 8 }}>
          <input type="checkbox" disabled={busy} checked={modelsAccepted} onChange={(event) => setModelsAccepted(event.target.checked)} />
          Autorizo enviar o conteúdo atual dos registros de memória abaixo e as evidências restantes aos modelos configurados da agência Memory Extraction,
          inclusive remotos, para reavaliação. O registro antigo pode conter informações cuja remoção foi solicitada; ele será lido para revisão, não como
          evidência de suporte. Se o lote ficar pendente antes da execução, autorizo sua retomada pelo disparo gerenciado na frequência configurada, inclusive
          após reinício, enquanto a política permanecer válida. Falhas parciais e resultados desconhecidos exigem reconciliação; esta autorização não habilita
          captura ou Chronicles.
        </label>
      )}
      {reassess.isPending && <InlineStatus tone="info">Reavaliação em execução. O resultado também ficará registrado na área de curadorias.</InlineStatus>}
      {reassess.data && (
        <div style={{ fontSize: 12 }}>
          Lote de reavaliação: {reassess.data.batchId} · {reassess.data.processed} fonte(s) processada(s). Consulte o estado e as execuções na área de
          curadorias.
        </div>
      )}
      {operations.data?.items.map((operation) => (
        <article key={operation.id} style={{ marginTop: 10, fontSize: 12 }}>
          <div>
            {new Date(operation.createdAt).toLocaleString()} · {operation.sourceCount} fonte(s) · {states[operation.state]}
          </div>
          <div>Apagamento completo não comprovado.</div>
          {operation.executionCleanup && (
            <div>
              Limpeza de artefatos de execução:{' '}
              {operation.executionCleanup.state === 'processed'
                ? 'etapas atuais processadas'
                : operation.executionCleanup.state === 'waiting'
                  ? 'aguardando execução encerrar ou referências serem liberadas'
                  : 'pendente'}
              . Conteúdo limpo em: {operation.executionCleanup.checkpoints} checkpoints, {operation.executionCleanup.snapshots} snapshots,{' '}
              {operation.executionCleanup.messages} mensagens, {operation.executionCleanup.responses} lotes de resposta, {operation.executionCleanup.events}{' '}
              eventos, {operation.executionCleanup.tasks} conteúdos de tarefas e {operation.executionCleanup.modelCalls} metadados de chamadas de modelo. Esses
              contadores não comprovam eliminação de todas as cópias ou resíduos.
            </div>
          )}
          {operation.providers.map((provider, index) => (
            <div key={index}>
              {provider.backend} · {provider.action === 'reassess' && provider.state === 'pending' ? 'Reavaliação necessária' : states[provider.state]}
              {' · '}
              {historyResidualStatus(provider.residuals)}
              {provider.checkpointEvidence && (
                <span>
                  {' · '}Resíduo observado no checkpoint {provider.checkpointEvidence.checkpoint}
                  {' em '}
                  {new Date(provider.checkpointEvidence.inspectedAt).toLocaleString()}
                  {' · '}Cobertura parcial: {provider.checkpointEvidence.commits} commits e {provider.checkpointEvidence.objects} objetos.
                </span>
              )}
              {provider.reassessmentBatchId && (
                <span>
                  {' · '}Lote: {provider.reassessmentBatchId}
                </span>
              )}
              {provider.errorCode === 'SQL_CLEANUP_PENDING' && <span>{' · '}Limpeza SQL deste registro pendente; nova tentativa exige reconciliação.</span>}
              {provider.walCleanup && (
                <span>
                  {' · '}WAL de auditoria:{' '}
                  {provider.walCleanup.state === 'verified'
                    ? 'registros selecionados removidos; outras cópias não verificadas'
                    : 'limpeza aguardando reconciliação'}
                </span>
              )}
              {provider.sqlCleanup && (
                <span>
                  {' · '}Versões SQL selecionadas: {provider.sqlCleanup.selectedVersions}
                  {' · '}
                  {provider.sqlCleanup.state === 'processed'
                    ? 'limpeza SQL confirmada; Git e outras cópias não verificados'
                    : 'publicação SQL aguardando reconciliação'}
                  {provider.sqlCleanup.processedAt && <> em {new Date(provider.sqlCleanup.processedAt).toLocaleString()}</>}.
                </span>
              )}
              {editable && provider.action === 'reassess' && provider.state === 'pending' && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy || !modelsAccepted}
                  onClick={() => reassess.mutate({ id: operation.id, operationId: provider.operationId, acknowledgeModelProcessing: true })}
                >
                  Reavaliar com a agência
                </Button>
              )}
            </div>
          ))}
          {operation.errorCode && (
            <InlineStatus tone="error">
              {operation.errorCode === 'SQL_CLEANUP_PENDING'
                ? 'A limpeza SQL permanece pendente. A retomada verificará o estado persistido antes de repetir qualquer escrita.'
                : 'A operação precisa de nova tentativa ou reconciliação.'}
            </InlineStatus>
          )}
          {editable && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => resume.mutate({ id: operation.id })}>
              Verificar e retomar exclusão
            </Button>
          )}
        </article>
      ))}
      <Button size="sm" variant="ghost" disabled={offset === 0 || operations.isFetching} onClick={() => setOffset(Math.max(0, offset - 50))}>
        Exclusões anteriores
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={operations.data?.nextOffset == null || operations.isFetching}
        onClick={() => {
          if (operations.data?.nextOffset != null) setOffset(operations.data.nextOffset);
        }}
      >
        Mais exclusões
      </Button>
      {(request.error || resume.error || reassess.error || operations.error) && (
        <InlineStatus tone="error">Não foi possível concluir esta etapa. Consulte o estado persistido antes de repetir.</InlineStatus>
      )}
    </details>
  );
}
