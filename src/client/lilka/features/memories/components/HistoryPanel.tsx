import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { trpc } from '@/client/lilka/service';
import type { HistoryCaptureCapabilities } from '@/server/shared/schemas/history-capture-capabilities';
import { historyCaptureStatusLabel } from '../historyCaptureStatus';
import { historyEvidenceStatus } from '../historyEvidenceStatus';
import { historyPersonalCacheHash } from '../historyPersonalCache';
import { memoryEntryStyle } from '../memoryUiShared';
import { HistoryCaptureCapabilitiesPanel } from './HistoryCaptureCapabilitiesPanel';
import { HistoryCaptureDeliveryStatus } from './HistoryCaptureDeliveryStatus';
import { HistoryDeletionPanel } from './HistoryDeletionPanel';
import { HistoryExecutionJournal } from './HistoryExecutionJournal';
import { HistoryProjectRules } from './HistoryProjectRules';
import { HistoryStorageCapacityStatus } from './HistoryStorageCapacityStatus';

const curationReasons: Record<string, string> = {
  CURATION_DEPENDENCIES_UNAVAILABLE:
    'Aguardando agência, modelo ou provedor disponível e preparado. Nenhuma tentativa foi iniciada; prepare as dependências e processe as fontes pendentes.',
  CURATION_POLICY_REAUTHORIZATION_REQUIRED:
    'A política mudou antes da execução. O lote não foi enviado ao modelo e precisa de nova autorização; repetir sob a autorização antiga não é permitido.',
  CURATION_POLICY_REVOKED:
    'Lote encerrado após mudança de política, sem escritas nos provedores. As fontes foram preservadas, mas não serão reprocessadas automaticamente.',
  CURATION_POLICY_REVOKED_RESULTS_PRESERVED:
    'Lote encerrado após mudança de política. Chronicles já publicados foram preservados; nenhuma escrita nos provedores ou nova execução foi realizada nesta recuperação.',
  CURATION_READ_BUDGET_EXHAUSTED: 'O orçamento de leitura desta tarefa foi esgotado. Há trabalho pendente; verifique os resultados parciais antes de retomar.',
  LEASE_EXPIRED_RECONCILIATION_REQUIRED: 'O executor parou de renovar a reserva. Verifique os resultados antes de retomar.',
  PROVIDER_OR_EXECUTION_RECONCILIATION_REQUIRED: 'O resultado da execução ou de uma escrita é incerto. A retomada exige reconciliação.',
  CURATION_INCOMPLETE: 'A tarefa não concluiu todos os resultados esperados ou houve falha parcial.',
  CURATION_FAILED: 'A curadoria falhou; os dados existentes foram preservados.',
  PUBLICATION_RECONCILED_AFTER_INTERRUPTION: 'Publicação confirmada após interrupção, sem executar o modelo novamente.',
};
const chronicleEntryLabels = { event: 'Acontecimento', decision: 'Decisão', outcome: 'Resultado', pending: 'Pendência' };

export function HistoryPanel({ projectId, editable }: { projectId?: string; editable: boolean }) {
  const { user, isLoading: authLoading } = useAuth();
  const accountKey = historyPersonalCacheHash(user)([]);
  const [offset, setOffset] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: These keys intentionally reset or refresh state when the owning context changes.
  useEffect(() => {
    setOffset(0);
  }, [projectId]);
  const query = trpc.historyRouter.overview.useQuery(
    { projectId, offset },
    { enabled: !authLoading, queryKeyHashFn: historyPersonalCacheHash(user), gcTime: 0, staleTime: 0, refetchInterval: offset === 0 ? 15_000 : false },
  );
  const usage = trpc.historyRouter.storageUsage.useQuery(
    {},
    { enabled: !projectId && !authLoading, staleTime: 0, gcTime: 0, queryKeyHashFn: historyPersonalCacheHash(user), refetchOnWindowFocus: false },
  );
  const configure = trpc.historyRouter.configure.useMutation({
    onSuccess: () => {
      void query.refetch();
      if (!projectId) void usage.refetch();
    },
  });
  const run = trpc.historyRouter.run.useMutation({ onSettled: () => void query.refetch() });
  const retry = trpc.historyRouter.retryBatch.useMutation({ onSettled: () => void query.refetch() });
  const reauthorize = trpc.historyRouter.reauthorizeBatch.useMutation({ onSettled: () => void query.refetch() });
  const [disclosure, setDisclosure] = useState(false);
  const [sourceId, setSourceId] = useState<string>();
  const [surfaces, setSurfaces] = useState<Array<{ id: string; name: string }>>([]);
  const [captureState, setCaptureState] = useState<string>();
  const [statusDeliveryError, setStatusDeliveryError] = useState(false);
  const [captureCapabilities, setCaptureCapabilities] = useState<HistoryCaptureCapabilities>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: These keys intentionally reset or refresh state when the owning context changes.
  useEffect(() => {
    setDisclosure(false);
    setSourceId(undefined);
    setSurfaces([]);
    setOffset(0);
    setCaptureState(undefined);
    setCaptureCapabilities(undefined);
    setStatusDeliveryError(false);
  }, [accountKey]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: These keys intentionally reset or refresh state when the owning context changes.
  useEffect(() => {
    if (projectId || !window.electronAPI?.getHistoryCaptureStatus) return;
    let active = true;
    const refresh = () => {
      void window.electronAPI
        ?.getHistoryCaptureStatus?.()
        .then((value) => {
          if (active) {
            setCaptureState(value.state);
            setCaptureCapabilities(value.capabilities);
            setStatusDeliveryError(value.statusDeliveryError === true);
          }
        })
        .catch(() => {
          if (active) {
            setCaptureState('unavailable');
            setCaptureCapabilities(undefined);
          }
        });
    };
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [projectId, accountKey]);
  const source = trpc.historyRouter.readSource.useQuery(
    { id: sourceId ?? '' },
    { enabled: !!sourceId && !projectId && !authLoading, queryKeyHashFn: historyPersonalCacheHash(user), gcTime: 0, staleTime: 0 },
  );
  const sourceText = source.error
    ? 'Não foi possível consultar a evidência.'
    : (source.data?.text ?? (source.data ? historyEvidenceStatus(source.data.state).description : 'Carregando evidência…'));
  const setting = query.data?.setting;
  return (
    <section style={{ ...memoryEntryStyle, marginTop: 12 }} aria-label="Chronicles e Computer History">
      <strong>Chronicles e Computer History</strong>
      <p style={{ fontSize: 12 }}>
        Chronicles organiza acontecimentos e decisões. A extração usa ai-memory e MemPalace, independentemente de gerar Chronicles.
      </p>
      {query.isLoading && <InlineStatus>Carregando configurações…</InlineStatus>}
      {setting && (
        <>
          {editable && (
            <label style={{ display: 'block', fontSize: 12, marginBottom: 12 }}>
              <input type="checkbox" checked={disclosure} onChange={(event) => setDisclosure(event.target.checked)} /> Autorizo o processamento dos textos e
              imagens pelos modelos configurados nas agências, inclusive provedores remotos.
            </label>
          )}
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            {!projectId && (
              <label>
                <input
                  type="checkbox"
                  checked={setting.policy.enabled}
                  disabled={!editable || configure.isPending || (!setting.policy.enabled && !disclosure)}
                  onChange={(event) =>
                    configure.mutate({ policy: { ...setting.policy, enabled: event.target.checked }, processingDisclosureAccepted: disclosure })
                  }
                />{' '}
                Computer History neste dispositivo
              </label>
            )}
            <label>
              <input
                type="checkbox"
                checked={setting.chroniclesEnabled}
                disabled={!editable || configure.isPending || (!setting.chroniclesEnabled && !disclosure)}
                onChange={(event) => configure.mutate({ projectId, chroniclesEnabled: event.target.checked, processingDisclosureAccepted: disclosure })}
              />{' '}
              Chronicles {projectId ? 'do projeto' : 'pessoal'}
            </label>
          </div>
          <InlineStatus compact style={{ marginTop: 10 }}>
            {projectId
              ? 'Chronicles desligado não desativa a memória de fontes explicitamente vinculadas.'
              : `Captura: ${historyCaptureStatusLabel(captureState ?? setting.captureState)}`}
          </InlineStatus>
          {!projectId && <HistoryCaptureCapabilitiesPanel capabilities={captureCapabilities} />}
          {!projectId && <HistoryCaptureDeliveryStatus failed={statusDeliveryError} />}
          {!projectId && !!query.data?.captureStatuses?.length && (
            <details>
              <summary>Estados recentes da captura (até 20)</summary>
              <p style={{ fontSize: 12 }}>
                Ocorrências informadas pelo dispositivo, não uma linha do tempo completa. Ausência de registros não prova captura contínua nem ausência de
                atividade. O horário observado pode divergir do recebimento pelo servidor.
              </p>
              {query.data.captureStatuses.map((item) => (
                <p key={item.id} style={{ fontSize: 12 }}>
                  {historyCaptureStatusLabel(item.state)} · Observado: {item.observedAt} · Recebido (UTC): {item.receivedAt}
                </p>
              ))}
            </details>
          )}
          {!projectId && !!query.data?.deliveryGaps?.length && (
            <details>
              <summary>Lacunas na entrega do histórico</summary>
              <p style={{ fontSize: 12 }}>
                Há eventos não recebidos nas sessões abaixo. Isso indica cobertura incompleta, não ausência de atividade. A causa não foi determinada; eventos
                atrasados podem preencher essas lacunas.
              </p>
              {query.data.deliveryGaps.map((gap) => (
                <p key={gap.sessionId} style={{ fontSize: 12 }}>
                  Sessão {gap.sessionId}: {gap.missingCount} eventos não recebidos
                </p>
              ))}
            </details>
          )}
          {!projectId && setting.policy.enabled && (
            <div style={{ marginTop: 10 }}>
              <p style={{ fontSize: 12 }}>
                No macOS, Chrome/Chromium, Safari e Dia podem solicitar permissão de Automação para identificar o site ativo. Somente a origem do site é
                registrada, sem caminho ou parâmetros da URL. Com exclusões de sites configuradas, superfícies sem identidade de site disponível ficam
                indisponíveis para captura.
              </p>
              <p style={{ fontSize: 12 }}>
                Selecione a janela a acompanhar. A captura de uma tela inclui seu conteúdo visível. Pause antes de abrir informações sensíveis. A seleção
                precisa ser renovada após reiniciar o app.
              </p>
              <Button
                size="sm"
                variant="ghost"
                disabled={!window.electronAPI?.getDesktopSources}
                onClick={() => {
                  void window.electronAPI?.getDesktopSources?.().then(setSurfaces);
                }}
              >
                Selecionar superfície
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  void window.electronAPI?.selectHistorySurface?.(null).then((value) => setCaptureState(value.state));
                }}
              >
                Pausar captura
              </Button>
              {surfaces.length > 0 && (
                <select
                  aria-label="Superfície de captura"
                  style={inputStyle}
                  defaultValue=""
                  onChange={(event) => {
                    void window.electronAPI?.selectHistorySurface?.(event.target.value || null).then((value) => {
                      setCaptureState(value.state);
                      setSurfaces([]);
                    });
                  }}
                >
                  <option value="">Selecione uma janela ou tela</option>
                  {surfaces.map((surface) => (
                    <option key={surface.id} value={surface.id}>
                      {surface.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          <p style={{ fontSize: 12 }}>
            Agências: Memory Extraction e Chronicle Curation · processamento a cada {setting.policy.curationMinutes} minutos · última execução:{' '}
            {setting.lastProcessedAt ? new Date(setting.lastProcessedAt).toLocaleString() : 'nenhuma'}
          </p>
          {!!query.data?.seedReviews?.length && (
            <details role="status">
              <summary>Configurações de curadoria diferem da seed atual</summary>
              <p style={{ fontSize: 12 }}>
                Suas personalizações foram preservadas. Revise os agentes e as agências abaixo antes de usar as novas capacidades. Este aviso não aplica
                alterações automaticamente.
              </p>
              {query.data.seedReviews.map((review) => (
                <p key={`${review.targetType}-${review.targetId}-${review.seedVersion}`} style={{ fontSize: 12 }}>
                  {review.targetType === 'agent' ? 'Agente' : 'Agência'}: {review.targetId} · versão proposta: {review.seedVersion}
                </p>
              ))}
            </details>
          )}
          <form
            key={`budget-${setting.version}`}
            onSubmit={(event) => {
              event.preventDefault();
              const values = new FormData(event.currentTarget);
              configure.mutate({
                projectId,
                policy: { ...setting.policy, maxExecutionSeconds: Number(values.get('seconds')) },
                processingDisclosureAccepted: disclosure,
              });
            }}
          >
            <label style={{ fontSize: 12 }}>
              Limite por execução (segundos)
              <input
                name="seconds"
                aria-label="Limite de curadoria em segundos"
                type="number"
                min={30}
                max={3600}
                step={1}
                required
                defaultValue={setting.policy.maxExecutionSeconds}
                disabled={!editable || configure.isPending}
                style={inputStyle}
              />
            </label>
            <Button size="sm" variant="ghost" type="submit" disabled={!editable || configure.isPending}>
              Salvar limite
            </Button>
          </form>
          {query.data?.automation && (
            <details>
              <summary>Automação gerenciada · {query.data.automation.active ? 'ativa' : 'inativa'}</summary>
              <p style={{ fontSize: 12 }}>
                Disparo: {query.data.automation.triggerId ?? 'ainda não configurado'}
                <br />
                Extração de memória: {query.data.automation.memoryEnabled ? 'habilitada' : 'desabilitada'} · Chronicles:{' '}
                {query.data.automation.chroniclesEnabled ? 'habilitado' : 'desabilitado'}
              </p>
              {projectId &&
                query.data.automation.linkedRules.map((rule, index) => (
                  <p key={`${rule.kind}-${rule.value}-${index}`} style={{ fontSize: 12 }}>
                    Vínculo autorizado nas configurações pessoais: {rule.kind} · {rule.value}
                  </p>
                ))}
              {query.data.automation.reassessmentPending && (
                <p style={{ fontSize: 12 }}>Reavaliação pendente com retomada autorizada neste disparo. Isso não habilita captura nem novos Chronicles.</p>
              )}
            </details>
          )}
          {!projectId && (
            <details>
              <summary>Retenção e exclusões</summary>
              <p style={{ fontSize: 12 }}>
                Screenshots: {setting.policy.screenshotDays} dias · texto: {setting.policy.textDays} dias · limite:{' '}
                {(setting.policy.maxBytes / 1024 ** 3).toFixed(1)} GiB. Chronicles e memórias permanecem após expiração das fontes.
              </p>
              <p style={{ fontSize: 12 }}>
                {usage.data?.state === 'measured'
                  ? `Uso físico observado: ${usage.data.bytes.toLocaleString()} bytes (${(usage.data.bytes / 1024 ** 2).toFixed(2)} MiB) em ${usage.data.files} arquivos, incluindo filas locais. Medição não atômica; não comprova aplicação da cota global.`
                  : usage.isLoading
                    ? 'Medindo armazenamento privado…'
                    : 'Medição física indisponível; não significa uso zero.'}
              </p>
              <HistoryStorageCapacityStatus bytes={usage.data?.state === 'measured' ? usage.data.bytes : undefined} maxBytes={setting.policy.maxBytes} />
              {usage.data?.state === 'measured' && (
                <p style={{ fontSize: 12 }}>Medição realizada em {new Date(usage.data.observedAt).toLocaleString()}. O uso pode ter mudado desde então.</p>
              )}
              <Button size="sm" variant="ghost" disabled={usage.isFetching || authLoading} onClick={() => void usage.refetch()}>
                {usage.isFetching ? 'Medindo armazenamento…' : 'Atualizar uso de armazenamento'}
              </Button>
              <form
                key={`retention-${setting.version}`}
                onSubmit={(event) => {
                  event.preventDefault();
                  const values = new FormData(event.currentTarget);
                  configure.mutate({
                    policy: {
                      ...setting.policy,
                      screenshotDays: Number(values.get('screenshotDays')),
                      textDays: Number(values.get('textDays')),
                      maxBytes: Math.round(Number(values.get('maxMiB')) * 1024 ** 2),
                    },
                    processingDisclosureAccepted: disclosure,
                  });
                }}
              >
                <fieldset disabled={!editable || configure.isPending} style={{ border: 0, padding: 0, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <label>
                    Screenshots (dias)
                    <input
                      aria-label="Retenção de screenshots em dias"
                      name="screenshotDays"
                      type="number"
                      min={1}
                      max={365}
                      step={1}
                      required
                      defaultValue={setting.policy.screenshotDays}
                      style={inputStyle}
                    />
                  </label>
                  <label>
                    Texto bruto (dias)
                    <input
                      aria-label="Retenção de texto em dias"
                      name="textDays"
                      type="number"
                      min={1}
                      max={365}
                      step={1}
                      required
                      defaultValue={setting.policy.textDays}
                      style={inputStyle}
                    />
                  </label>
                  <label>
                    Armazenamento (MiB)
                    <input
                      aria-label="Limite de armazenamento em MiB"
                      name="maxMiB"
                      type="number"
                      min={64}
                      max={102400}
                      step={1}
                      required
                      defaultValue={Math.round(setting.policy.maxBytes / 1024 ** 2)}
                      style={inputStyle}
                    />
                  </label>
                  <Button size="sm" variant="ghost" type="submit">
                    Salvar retenção
                  </Button>
                </fieldset>
                <p style={{ fontSize: 12 }}>
                  Reduzir os limites remove fontes antigas na próxima limpeza automática, inclusive com captura desligada. Isso não exclui Chronicles ou
                  memórias derivados.
                </p>
              </form>
              <label style={{ display: 'block', fontSize: 12 }}>
                Aplicativos excluídos (identificadores, um por linha)
                <textarea
                  style={inputStyle}
                  defaultValue={setting.policy.excludedApps.join('\n')}
                  disabled={!editable}
                  onBlur={(event) => {
                    const excludedApps = event.target.value
                      .split('\n')
                      .map((value) => value.trim())
                      .filter(Boolean);
                    if (JSON.stringify(excludedApps) !== JSON.stringify(setting.policy.excludedApps))
                      configure.mutate({ policy: { ...setting.policy, excludedApps }, processingDisclosureAccepted: disclosure });
                  }}
                />
              </label>
              <label style={{ display: 'block', fontSize: 12 }}>
                Domínios excluídos (um por linha)
                <textarea
                  style={inputStyle}
                  defaultValue={setting.policy.excludedDomains.join('\n')}
                  disabled={!editable}
                  onBlur={(event) => {
                    const excludedDomains = event.target.value
                      .split('\n')
                      .map((value) => value.trim())
                      .filter(Boolean);
                    if (JSON.stringify(excludedDomains) !== JSON.stringify(setting.policy.excludedDomains))
                      configure.mutate({ policy: { ...setting.policy, excludedDomains }, processingDisclosureAccepted: disclosure });
                  }}
                />
              </label>
            </details>
          )}
          {!projectId && (
            <HistoryProjectRules
              rules={setting.rules}
              disabled={!editable || configure.isPending}
              save={(rules) => configure.mutate({ rules, processingDisclosureAccepted: disclosure })}
            />
          )}
          <details style={{ marginTop: 12 }}>
            <summary>Orçamento de leitura por tarefa</summary>
            <form
              key={`budget-${setting.version}`}
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                configure.mutate({
                  projectId,
                  policy: {
                    ...setting.policy,
                    maxReadCalls: Number(data.get('maxReadCalls')),
                    maxReadTextCharacters: Number(data.get('maxReadTextCharacters')),
                    maxReadImageBytes: Number(data.get('maxReadImageBytes')),
                  },
                  processingDisclosureAccepted: disclosure,
                });
              }}
            >
              <fieldset disabled={!editable || configure.isPending}>
                <label>
                  Chamadas de leitura
                  <input name="maxReadCalls" type="number" min={1} max={2000} step={1} required defaultValue={setting.policy.maxReadCalls} style={inputStyle} />
                </label>
                <label>
                  Caracteres de texto
                  <input
                    name="maxReadTextCharacters"
                    type="number"
                    min={16000}
                    max={10000000}
                    step={1}
                    required
                    defaultValue={setting.policy.maxReadTextCharacters}
                    style={inputStyle}
                  />
                </label>
                <label>
                  Bytes de imagens
                  <input
                    name="maxReadImageBytes"
                    type="number"
                    min={0}
                    max={268435456}
                    step={1}
                    required
                    defaultValue={setting.policy.maxReadImageBytes}
                    style={inputStyle}
                  />
                </label>
                <Button size="sm" variant="ghost" type="submit">
                  Salvar orçamento
                </Button>
              </fieldset>
              <p style={{ fontSize: 12 }}>
                Leituras repetidas também contam. Alterar a política invalida a autorização de tarefas pendentes; não zera o consumo de tarefas existentes.
                Estes limites não representam custo ou tokens do modelo.
              </p>
            </form>
          </details>
          {editable && (
            <Button size="sm" variant="ghost" disabled={run.isPending || !query.data?.automation.canProcess} onClick={() => run.mutate({ projectId })}>
              {run.isPending ? 'Processando…' : 'Processar fontes pendentes'}
            </Button>
          )}
          <details style={{ marginTop: 12 }}>
            <summary>Chronicles ({query.data?.chronicles.length ?? 0})</summary>
            {query.data?.chronicles.map((item) => (
              <article key={item.id} style={{ marginTop: 12 }}>
                <strong>
                  {item.localDate} · revisão {item.revision}
                </strong>
                <p style={{ whiteSpace: 'pre-wrap' }}>{item.summary}</p>
                <small>
                  {item.sources.length} fontes · tarefa {item.taskId}
                </small>
                {!!item.entries?.length && (
                  <details>
                    <summary>Acontecimentos, decisões, resultados e pendências</summary>
                    {item.entries.map((entry, index) => (
                      <div key={index} style={{ marginTop: 8 }}>
                        <strong>{chronicleEntryLabels[entry.kind]}</strong>
                        <p style={{ whiteSpace: 'pre-wrap' }}>{entry.text}</p>
                        <small>Fontes: {entry.sourceIds.join(', ')}</small>
                      </div>
                    ))}
                  </details>
                )}
                {item.evidence.some((source) => source.state !== 'available') && (
                  <InlineStatus compact>
                    A evidência original de parte deste Chronicle expirou, foi excluída ou está indisponível. O artefato foi preservado.
                  </InlineStatus>
                )}
                <details>
                  <summary>Proveniência</summary>
                  <div style={{ fontSize: 12, overflowWrap: 'anywhere', marginTop: 6 }}>
                    Processado em: {item.createdAt}
                    <br />
                    Lote: {item.batchId}
                    <br />
                    Versão da agência: {item.agencyVersion}
                    <br />
                    Versão do prompt: {item.promptVersion}
                  </div>
                  {item.sources.map((reference) => {
                    const evidence = item.evidence.find((source) => source.id === reference.id);
                    return (
                      <div key={reference.id} style={{ fontSize: 12, overflowWrap: 'anywhere', marginTop: 6 }}>
                        {reference.kind} · {reference.observedAt} ·{' '}
                        <span title={historyEvidenceStatus(evidence?.state).description}>{historyEvidenceStatus(evidence?.state).label}</span>
                        <br />
                        Fonte: {reference.id}
                        <br />
                        SHA-256: {reference.hash}
                        {!projectId && evidence?.state === 'available' && (
                          <div style={{ marginTop: 6 }}>
                            <Button size="sm" variant="ghost" onClick={() => setSourceId(reference.id)}>
                              Consultar evidência
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </details>
              </article>
            ))}
          </details>
          <details style={{ marginTop: 12 }}>
            <summary>Execuções de curadoria ({query.data?.batches.length ?? 0})</summary>
            {query.data?.batches.map((batch) => (
              <div key={batch.id}>
                {batch.purpose} · {batch.state} · {batch.attempts} tentativa(s) {batch.errorCode && (curationReasons[batch.errorCode] ?? batch.errorCode)}{' '}
                {editable && batch.errorCode === 'CURATION_POLICY_REAUTHORIZATION_REQUIRED' && batch.attempts === 0 ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={reauthorize.isPending}
                    onClick={() => reauthorize.mutate({ id: batch.id, acknowledgeCurrentPolicy: true })}
                  >
                    Autorizar com a política atual e processar
                  </Button>
                ) : (
                  editable &&
                  ['unknown', 'failed', 'partial'].includes(batch.state) && (
                    <Button size="sm" variant="ghost" disabled={retry.isPending} onClick={() => retry.mutate({ id: batch.id })}>
                      Verificar e retomar
                    </Button>
                  )
                )}
                <HistoryExecutionJournal batchId={batch.id} projectId={projectId} />
              </div>
            ))}
          </details>
          <details style={{ marginTop: 12 }}>
            <summary>Fontes recentes ({query.data?.sources.length ?? 0})</summary>
            {query.data?.sources.map((item) => (
              <div key={item.id} style={{ marginTop: 6 }}>
                {item.localDate} · {item.kind} · <span title={historyEvidenceStatus(item.state).description}>{historyEvidenceStatus(item.state).label}</span>{' '}
                {!projectId && (
                  <Button size="sm" variant="ghost" onClick={() => setSourceId(item.id)}>
                    Abrir
                  </Button>
                )}
              </div>
            ))}
          </details>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <Button size="sm" variant="ghost" disabled={offset === 0 || query.isFetching} onClick={() => setOffset(Math.max(0, offset - 50))}>
              Página anterior
            </Button>
            <span style={{ fontSize: 12 }}>Página {Math.floor(offset / 50) + 1}</span>
            <Button
              size="sm"
              variant="ghost"
              disabled={query.data?.nextOffset == null || query.isFetching}
              onClick={() => {
                if (query.data?.nextOffset != null) setOffset(query.data.nextOffset);
              }}
            >
              Registros mais antigos
            </Button>
          </div>
          {!projectId && (
            <HistoryDeletionPanel
              sources={query.data?.sources ?? []}
              editable={editable}
              onChanged={() => {
                setSourceId(undefined);
                void query.refetch();
              }}
            />
          )}
          {sourceId && !projectId && (
            <div>
              <Button size="sm" variant="ghost" onClick={() => setSourceId(undefined)}>
                Fechar fonte
              </Button>
              <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 300, overflow: 'auto' }}>{sourceText}</pre>
              {!source.error && source.data?.screenshot && (
                <img alt="Captura da fonte selecionada" style={{ maxWidth: '100%' }} src={`data:image/png;base64,${source.data.screenshot.data}`} />
              )}
            </div>
          )}
        </>
      )}
      {(query.error || configure.error || run.error || retry.error || reauthorize.error || source.error) && (
        <InlineStatus tone="error">
          {query.error?.message ??
            configure.error?.message ??
            run.error?.message ??
            retry.error?.message ??
            reauthorize.error?.message ??
            source.error?.message}
        </InlineStatus>
      )}
    </section>
  );
}
