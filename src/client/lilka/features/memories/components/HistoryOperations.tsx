import { useState } from 'react';
import type { z } from 'zod';
import { Button } from '@/client/lilka/components/atoms/Button';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { t, UI_LOCALE } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { HistoryOverviewSchema } from '@/server/lilka/memories/inbound/dtos/history.dto';
import { historyPersonalCacheHash } from '../historyPersonalCache';

type Overview = z.infer<typeof HistoryOverviewSchema>;
export function HistoryOperations({
  projectId,
  editable,
  overview,
  refresh,
  processingAccepted,
}: {
  projectId?: string;
  editable: boolean;
  overview: Overview;
  refresh: () => void;
  processingAccepted: boolean;
}) {
  const { user } = useAuth();
  const privateOptions = {
    queryKeyHashFn: historyPersonalCacheHash(user),
    gcTime: 0,
    staleTime: 0,
  };
  const projects = trpc.historyRouter.attributionProjects.useQuery(undefined, { ...privateOptions, enabled: !projectId });
  const [advanced, setAdvanced] = useState(false);
  const [error, setError] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [ackPolicy, setAckPolicy] = useState(false);
  const [policy, setPolicy] = useState(overview.setting.policy);
  const [rules, setRules] = useState(overview.setting.rules);
  const [deletionOffset, setDeletionOffset] = useState(0);
  const storage = trpc.historyRouter.storageUsage.useQuery({}, { ...privateOptions, enabled: advanced });
  const deletions = trpc.historyDeletionRouter.list.useQuery({ offset: deletionOffset }, { ...privateOptions, enabled: advanced });
  const source = trpc.historyRouter.readSource.useQuery({ id: sourceId }, { ...privateOptions, enabled: !!sourceId });
  const [batchId, setBatchId] = useState('');
  const journal = trpc.historyRouter.executionJournal.useQuery({ batchId, projectId }, { ...privateOptions, enabled: !!batchId });
  const configure = trpc.historyRouter.configure.useMutation();
  const retry = trpc.historyRouter.retryBatch.useMutation();
  const reauthorize = trpc.historyRouter.reauthorizeBatch.useMutation();
  const remove = trpc.historyDeletionRouter.request.useMutation();
  const resume = trpc.historyDeletionRouter.resume.useMutation();
  const [busy, setBusy] = useState(false);
  const execute = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      refresh();
      await deletions.refetch();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    execute(async () => {
      if (rules.some((rule) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rule.projectId) || !rule.value.trim()))
        throw new Error(t('history.controls.invalidRule'));
      const result = await configure.mutateAsync({
        projectId,
        processingDisclosureAccepted: processingAccepted,
        policy: { ...policy, enabled: overview.setting.policy.enabled },
        ...(!projectId ? { rules } : {}),
      });
      setPolicy(result.setting.policy);
      setRules(result.setting.rules);
    });
  return (
    <details open={advanced} onToggle={(event) => setAdvanced(event.currentTarget.open)}>
      <summary>{t('history.controls.advanced')}</summary>
      {advanced ? (
        <div
          style={{
            display: 'grid',
            gap: 14,
            minWidth: 0,
            overflowWrap: 'anywhere',
          }}
        >
          {error ? <p role="alert">{error}</p> : null}
          <section aria-label={t('history.controls.status')}>
            <strong>{t('history.controls.status')}</strong>
            <p>
              {t('history.controls.capture')}: {overview.setting.captureState ?? '—'} · {t('history.controls.lastCapture')}:{' '}
              {overview.setting.lastCaptureAt ?? '—'}
            </p>
            {overview.captureStatuses.map((status, index) => (
              <pre key={index} style={{ whiteSpace: 'pre-wrap' }}>
                {JSON.stringify(status, null, 2)}
              </pre>
            ))}
            <p>
              {t('history.controls.delivery')}: {overview.deliveryGaps.map((gap) => `${gap.sessionId}: ${gap.missingCount}`).join(', ') || '0'}
            </p>
            <p>
              {t('history.controls.storage')}:{' '}
              {storage.data?.state === 'measured'
                ? `${new Intl.NumberFormat(UI_LOCALE, { maximumFractionDigits: 2 }).format(storage.data.bytes / 1024 / 1024)} MiB (${storage.data.bytes} bytes) / ${storage.data.files}`
                : t('history.controls.unavailable')}
            </p>
            {storage.error ? <p role="alert">{storage.error.message}</p> : null}
            <Button
              onClick={() => {
                refresh();
                void storage.refetch();
                void deletions.refetch();
              }}
            >
              {t('history.controls.retry')}
            </Button>
          </section>
          <fieldset disabled={!editable || busy} style={{ minWidth: 0 }}>
            <legend>{t('history.controls.policy')}</legend>
            {Object.entries(policy)
              .filter(([, value]) => typeof value === 'number')
              .map(([key, value]) => (
                <label
                  key={key}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 8,
                    marginBlock: 8,
                  }}
                >
                  {t(`history.policy.${key}`)}
                  <input
                    type="number"
                    required
                    value={value as number}
                    onChange={(event) =>
                      setPolicy({
                        ...policy,
                        [key]: event.target.valueAsNumber,
                      })
                    }
                  />
                </label>
              ))}
            {(['excludedApps', 'excludedDomains'] as const).map((key) => (
              <label key={key} style={{ display: 'grid', gap: 6 }}>
                {t(`history.policy.${key}`)}
                <textarea
                  value={policy[key].join('\n')}
                  onChange={(event) =>
                    setPolicy({
                      ...policy,
                      [key]: event.target.value
                        .split('\n')
                        .map((value) => value.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </label>
            ))}
            {!projectId ? (
              <fieldset disabled={!processingAccepted} style={{ minWidth: 0 }}>
                <legend>{t('history.controls.rules')}</legend>
                <p>{t('history.controls.rulesHelp')}</p>
                <p>{t('qa.history.consent.preview')}</p>
                {projects.error ? <p role="alert">{projects.error.message}</p> : null}
                {rules.map((rule, index) => (
                  <div key={index} style={{ display: 'grid', gap: 6, marginBlock: 12 }}>
                    <label>
                      {t('history.controls.projectId')}
                      <select
                        aria-label={`${t('history.controls.projectId')} ${index + 1}`}
                        value={rule.projectId}
                        onChange={(event) => setRules(rules.map((item, i) => (i === index ? { ...item, projectId: event.target.value } : item)))}
                      >
                        <option value="">{t('qa.history.select.project')}</option>
                        {rule.projectId && !(projects.data ?? []).some((project) => project.id === rule.projectId) ? (
                          <option value={rule.projectId} disabled>
                            {t('qa.history.project.unavailable')} · {rule.projectId}
                          </option>
                        ) : null}
                        {(projects.data ?? []).map((project) => (
                          <option key={project.id} value={project.id}>
                            {project.name} · {project.id.slice(0, 8)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {t('history.controls.ruleKind')}
                      <select
                        value={rule.kind}
                        onChange={(event) =>
                          setRules(rules.map((item, i) => (i === index ? { ...item, kind: event.target.value as 'app' | 'domain' | 'folder' } : item)))
                        }
                      >
                        {['app', 'domain', 'folder'].map((kind) => (
                          <option key={kind} value={kind}>
                            {t(`history.controls.kind.${kind}`)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {t('history.controls.ruleValue')}
                      <input
                        value={rule.value}
                        onChange={(event) => setRules(rules.map((item, i) => (i === index ? { ...item, value: event.target.value } : item)))}
                      />
                    </label>
                    <output aria-live="polite">{`${rule.kind}: ${rule.value || '—'} → ${(projects.data ?? []).find((project) => project.id === rule.projectId)?.name ?? t('qa.history.project.unavailable')}`}</output>
                    <Button onClick={() => setRules(rules.filter((_, i) => i !== index))}>{t('history.controls.removeRule')}</Button>
                  </div>
                ))}
                <Button disabled={rules.length >= 200} onClick={() => setRules([...rules, { projectId: '', kind: 'app', value: '', authorized: true }])}>
                  {t('history.controls.addRule')}
                </Button>
              </fieldset>
            ) : null}
            <Button disabled={!editable || busy || rules.some((rule) => !rule.projectId || !rule.value.trim())} onClick={() => void save()}>
              {t('history.controls.save')}
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                setPolicy(overview.setting.policy);
                setRules(overview.setting.rules);
                setError('');
              }}
            >
              {t('components.cancel.c111e0')}
            </Button>
          </fieldset>
          <section aria-label={t('history.controls.batches')}>
            <strong>{t('history.controls.batches')}</strong>
            <label style={{ display: 'block' }}>
              <input type="checkbox" checked={ackPolicy} onChange={(event) => setAckPolicy(event.target.checked)} />
              {t('history.controls.reauthorizeConsent')}
            </label>
            {overview.batches.map((batch) => (
              <article key={batch.id}>
                <p>
                  {batch.id} · {batch.state} · {batch.errorCode}
                </p>
                <Button disabled={!editable || busy} onClick={() => void execute(() => retry.mutateAsync({ id: batch.id }))}>
                  {t('history.controls.retry')}
                </Button>
                <Button
                  disabled={!editable || busy || !ackPolicy}
                  onClick={() =>
                    void execute(() =>
                      reauthorize.mutateAsync({
                        id: batch.id,
                        acknowledgeCurrentPolicy: true,
                      }),
                    )
                  }
                >
                  {t('history.controls.reauthorize')}
                </Button>
                <Button onClick={() => setBatchId(batch.id)}>{t('history.controls.journal')}</Button>
              </article>
            ))}
            {journal.error ? (
              <div role="alert">
                {journal.error.message}
                <Button onClick={() => void journal.refetch()}>{t('history.controls.retry')}</Button>
              </div>
            ) : null}
            {journal.data ? <pre style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(journal.data, null, 2)}</pre> : null}
          </section>
          <section aria-label={t('history.controls.sources')}>
            <strong>{t('history.controls.sources')}</strong>
            {overview.sources.map((item) => (
              <div key={item.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={selected.includes(item.id)}
                    disabled={!editable || busy || (!selected.includes(item.id) && selected.length >= 100)}
                    onChange={(event) => setSelected(event.target.checked ? [...selected, item.id] : selected.filter((id) => id !== item.id))}
                  />
                  {item.localDate} · {item.kind} · {item.state}
                </label>
                <Button onClick={() => setSourceId(item.id)}>{t('history.controls.inspect')}</Button>
              </div>
            ))}
            {source.error ? (
              <div role="alert">
                {source.error.message}
                <Button onClick={() => void source.refetch()}>{t('history.controls.retry')}</Button>
              </div>
            ) : null}
            {source.data ? (
              <div>
                <p>{source.data.state}</p>
                <pre style={{ whiteSpace: 'pre-wrap' }}>{source.data.text}</pre>
                {source.data.screenshot ? (
                  <img
                    alt={t('history.controls.evidence')}
                    src={`data:${source.data.screenshot.mimeType};base64,${source.data.screenshot.data}`}
                    style={{ maxWidth: '100%' }}
                  />
                ) : null}
                <Button onClick={() => setSourceId('')}>{t('history.controls.close')}</Button>
              </div>
            ) : null}
            <label style={{ display: 'block' }}>
              <input type="checkbox" checked={confirmDelete} onChange={(event) => setConfirmDelete(event.target.checked)} />
              {t('history.controls.deleteConsent')}
            </label>
            <Button
              disabled={!editable || busy || !selected.length || !confirmDelete}
              onClick={() =>
                void execute(async () => {
                  await remove.mutateAsync({
                    sourceIds: selected,
                    acknowledgeIncompleteErasure: true,
                  });
                  setSelected([]);
                  setConfirmDelete(false);
                  setSourceId('');
                })
              }
            >
              {t('history.controls.delete')}
            </Button>
          </section>
          <section aria-label={t('history.controls.deletions')}>
            <strong>{t('history.controls.deletions')}</strong>
            <p>{t('history.controls.deletionsScope')}</p>
            <p>{t('history.controls.erasureLimit')}</p>
            {deletions.error ? <p role="alert">{deletions.error.message}</p> : null}
            {deletions.data?.items.map((item) => (
              <article key={item.id}>
                <pre style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(item, null, 2)}</pre>
                <Button disabled={!editable || busy} onClick={() => void execute(() => resume.mutateAsync({ id: item.id }))}>
                  {t('history.controls.reconcile')}
                </Button>
              </article>
            ))}
            <Button disabled={!deletionOffset} onClick={() => setDeletionOffset(Math.max(0, deletionOffset - 50))}>
              {t('memories.previous.page.070728')}
            </Button>
            <Button disabled={deletions.data?.nextOffset == null} onClick={() => setDeletionOffset(deletions.data?.nextOffset ?? 0)}>
              {t('components.oldest.records.f77de1')}
            </Button>
          </section>
        </div>
      ) : null}
    </details>
  );
}
