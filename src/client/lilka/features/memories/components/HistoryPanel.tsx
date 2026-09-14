import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { SystemBehaviorDetailPanel } from '@/client/lilka/features/projects/harness/sections/SystemBehaviorDetailPanel';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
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
  CURATION_DEPENDENCIES_UNAVAILABLE: uiText('memories.waiting.for.an.available.prepared.agency.model.or.provider.89acfe'),
  CURATION_POLICY_REAUTHORIZATION_REQUIRED: uiText('memories.the.policy.changed.before.execution.the.batch.was.not.bda47b'),
  CURATION_POLICY_REVOKED: uiText('memories.batch.closed.after.a.policy.change.without.provider.writes.7dc7e3'),
  CURATION_POLICY_REVOKED_RESULTS_PRESERVED: uiText('memories.batch.closed.after.a.policy.change.previously.published.chronicles.23a548'),
  CURATION_READ_BUDGET_EXHAUSTED: uiText('memories.this.task.s.read.budget.is.exhausted.work.remains.3b56d8'),
  LEASE_EXPIRED_RECONCILIATION_REQUIRED: uiText('components.the.executor.stopped.renewing.its.lease.check.results.before.be4c3b'),
  PROVIDER_OR_EXECUTION_RECONCILIATION_REQUIRED: uiText('memories.the.execution.or.write.outcome.is.uncertain.resumption.requires.8d6a2d'),
  CURATION_INCOMPLETE: uiText('memories.the.task.did.not.complete.all.expected.results.or.5318f7'),
  CURATION_FAILED: uiText('components.curation.failed.existing.data.was.preserved.f87929'),
  PUBLICATION_RECONCILED_AFTER_INTERRUPTION: uiText('memories.publication.confirmed.after.interruption.without.rerunning.the.model.1de375'),
};
const chronicleEntryLabels = {
  event: uiText('components.event.b74b37'),
  decision: uiText('memories.decision.3d31f8'),
  outcome: uiText('components.result.c7589d'),
  pending: uiText('memories.pending.issue.6cee3f'),
};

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
  // In personal scope, the ingestion agencies live on the home (profile) project. Resolve its id so
  // the Chronicles + Memory Extraction behavior agencies can be edited inline here.
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { enabled: !projectId && !authLoading, staleTime: 30_000 });
  const homeProjectId = !projectId
    ? ((projectsQuery.data as Array<{ id: string; workspaceKind?: string }> | undefined)?.find((item) => item.workspaceKind === 'home')?.id ?? null)
    : null;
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
    ? uiText('memories.could.not.query.the.evidence.ef8dea')
    : (source.data?.text ?? (source.data ? historyEvidenceStatus(source.data.state).description : uiText('memories.loading.evidence.0dde14')));
  const setting = query.data?.setting;
  return (
    <section style={{ ...memoryEntryStyle, marginTop: 12 }} aria-label={uiText('components.chronicles.and.computer.history.ef1eeb')}>
      <strong>{uiText('components.chronicles.and.computer.history.ef1eeb')}</strong>
      <p style={{ fontSize: 12 }}>{uiText('memories.chronicles.organizes.events.and.decisions.extraction.uses.ai.memory.26b92d')}</p>
      {query.isLoading && <InlineStatus>{uiText('memories.loading.settings.3be2d1')}</InlineStatus>}
      {setting && (
        <>
          {editable && (
            <label style={{ display: 'block', fontSize: 12, marginBottom: 12 }}>
              <input type="checkbox" checked={disclosure} onChange={(event) => setDisclosure(event.target.checked)} />{' '}
              {uiText('memories.i.authorize.processing.texts.and.images.using.the.models.b7dcda')}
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
                {uiText('components.computer.history.on.this.device.594c8f')}
              </label>
            )}
            <label>
              <input
                type="checkbox"
                checked={setting.chroniclesEnabled}
                disabled={!editable || configure.isPending || (!setting.chroniclesEnabled && !disclosure)}
                onChange={(event) => configure.mutate({ projectId, chroniclesEnabled: event.target.checked, processingDisclosureAccepted: disclosure })}
              />{' '}
              Chronicles {projectId ? uiText('memories.of.the.project.0f92ab') : uiText('components.personal.510480')}
            </label>
          </div>
          <InlineStatus compact style={{ marginTop: 10 }}>
            {projectId
              ? uiText('memories.disabling.chronicles.does.not.disable.memory.from.explicitly.linked.37b4e0')
              : uiText('memories.capture.b2e9a9', { value0: historyCaptureStatusLabel(captureState ?? setting.captureState) })}
          </InlineStatus>
          {!projectId && <HistoryCaptureCapabilitiesPanel capabilities={captureCapabilities} />}
          {!projectId && <HistoryCaptureDeliveryStatus failed={statusDeliveryError} />}
          {!projectId && !!query.data?.captureStatuses?.length && (
            <details>
              <summary>{uiText('memories.recent.capture.states.up.to.20.45ea45')}</summary>
              <p style={{ fontSize: 12 }}>{uiText('memories.occurrences.reported.by.the.device.not.a.complete.timeline.2194f8')}</p>
              {query.data.captureStatuses.map((item) => (
                <p key={item.id} style={{ fontSize: 12 }}>
                  {historyCaptureStatusLabel(item.state)} {uiText('components.observed.b4a60f')} {item.observedAt} {uiText('components.received.utc.f6078c')}{' '}
                  {item.receivedAt}
                </p>
              ))}
            </details>
          )}
          {!projectId && !!query.data?.deliveryGaps?.length && (
            <details>
              <summary>{uiText('memories.history.delivery.gaps.912c6c')}</summary>
              <p style={{ fontSize: 12 }}>{uiText('memories.some.events.from.the.sessions.below.have.not.been.fd725f')}</p>
              {query.data.deliveryGaps.map((gap) => (
                <p key={gap.sessionId} style={{ fontSize: 12 }}>
                  {uiText('memories.session.de10fc')} {gap.sessionId}: {gap.missingCount} {uiText('memories.events.not.received.f2e103')}
                </p>
              ))}
            </details>
          )}
          {!projectId && setting.policy.enabled && (
            <div style={{ marginTop: 10 }}>
              <p style={{ fontSize: 12 }}>{uiText('memories.on.macos.chrome.chromium.safari.and.dia.may.request.90b0f2')}</p>
              <p style={{ fontSize: 12 }}>{uiText('memories.select.the.window.to.monitor.screen.capture.includes.its.00903b')}</p>
              <Button
                size="sm"
                variant="ghost"
                disabled={!window.electronAPI?.getDesktopSources}
                onClick={() => {
                  void window.electronAPI?.getDesktopSources?.().then(setSurfaces);
                }}
              >
                {uiText('memories.select.surface.352d22')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  void window.electronAPI?.selectHistorySurface?.(null).then((value) => setCaptureState(value.state));
                }}
              >
                {uiText('memories.pause.capture.003497')}
              </Button>
              {surfaces.length > 0 && (
                <select className="lk-select lk-control-compact"
                  aria-label={uiText('memories.capture.surface.0cadb4')}
                 
                  defaultValue=""
                  onChange={(event) => {
                    void window.electronAPI?.selectHistorySurface?.(event.target.value || null).then((value) => {
                      setCaptureState(value.state);
                      setSurfaces([]);
                    });
                  }}
                >
                  <option value="">{uiText('memories.select.a.window.or.screen.6f648f')}</option>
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
            {uiText('memories.agencies.memory.extraction.and.chronicle.curation.processing.every.ef95c5')} {setting.policy.curationMinutes}{' '}
            {uiText('memories.minutes.last.run.f06d3d')}{' '}
            {setting.lastProcessedAt ? new Date(setting.lastProcessedAt).toLocaleString(UI_LOCALE) : uiText('console.none.815c88')}
          </p>
          {!!query.data?.seedReviews?.length && (
            <details role="status">
              <summary>{uiText('memories.curation.settings.differ.from.the.current.seed.7a8703')}</summary>
              <p style={{ fontSize: 12 }}>{uiText('memories.your.customizations.were.preserved.review.the.agents.and.agencies.b75302')}</p>
              {query.data.seedReviews.map((review) => (
                <p key={`${review.targetType}-${review.targetId}-${review.seedVersion}`} style={{ fontSize: 12 }}>
                  {review.targetType === 'agent' ? uiText('components.agent.354b2d') : uiText('components.agency.0a20ba')}: {review.targetId}{' '}
                  {uiText('memories.proposed.version.6736d4')} {review.seedVersion}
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
              {uiText('memories.time.limit.per.run.seconds.d3e84f')}
              <input
                name="seconds"
                aria-label={uiText('components.curation.limit.in.seconds.cb2b98')}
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
              {uiText('memories.save.limit.bd7fbb')}
            </Button>
          </form>
          {query.data?.automation && (
            <details>
              <summary>
                {uiText('memories.managed.automation.b40d7d')}{' '}
                {query.data.automation.active ? uiText('components.active.1b9e54') : uiText('components.inactive.50a9ec')}
              </summary>
              <p style={{ fontSize: 12 }}>
                {uiText('components.trigger.3faf1d')} {query.data.automation.triggerId ?? uiText('memories.not.configured.yet.e3bb88')}
                <br />
                {uiText('memories.memory.extraction.df718b')}{' '}
                {query.data.automation.memoryEnabled ? uiText('components.enabled.c28687') : uiText('components.disabled.2fb5af')} · Chronicles:{' '}
                {query.data.automation.chroniclesEnabled ? uiText('components.enabled.58d66b') : uiText('components.disabled.9f8751')}
              </p>
              {projectId &&
                query.data.automation.linkedRules.map((rule, index) => (
                  <p key={`${rule.kind}-${rule.value}-${index}`} style={{ fontSize: 12 }}>
                    {uiText('memories.authorized.binding.in.personal.settings.36aef4')} {rule.kind} · {rule.value}
                  </p>
                ))}
              {query.data.automation.reassessmentPending && (
                <p style={{ fontSize: 12 }}>{uiText('memories.pending.reevaluation.with.authorized.resumption.through.this.trigger.this.be447d')}</p>
              )}
            </details>
          )}
          {!projectId && homeProjectId && (
            <details style={{ marginTop: 12 }}>
              <summary>{uiText('projects.computer.history.ingestion.a1b2d0')}</summary>
              <p style={{ fontSize: 12 }}>{uiText('projects.computer.history.ingestion.help.a1b2d1')}</p>
              <div style={{ display: 'grid', gap: 24, marginTop: 12 }}>
                <SystemBehaviorDetailPanel behaviorKey="chronicle" fixedProjectId={homeProjectId} />
                <SystemBehaviorDetailPanel behaviorKey="memory-extraction" fixedProjectId={homeProjectId} />
              </div>
            </details>
          )}
          {!projectId && (
            <details>
              <summary>{uiText('memories.retention.and.exclusions.cd34a0')}</summary>
              <p style={{ fontSize: 12 }}>
                Screenshots: {setting.policy.screenshotDays} {uiText('components.days.text.ff6231')} {setting.policy.textDays}{' '}
                {uiText('components.days.limit.028dbd')} {(setting.policy.maxBytes / 1024 ** 3).toFixed(1)}{' '}
                {uiText('memories.gib.chronicles.and.memories.remain.after.sources.expire.f38962')}
              </p>
              <p style={{ fontSize: 12 }}>
                {usage.data?.state === 'measured'
                  ? uiText('memories.observed.physical.usage.bytes.mib.across.files.including.f16edc', {
                      value0: usage.data.bytes.toLocaleString(UI_LOCALE),
                      value1: (usage.data.bytes / 1024 ** 2).toFixed(2),
                      value2: usage.data.files,
                    })
                  : usage.isLoading
                    ? uiText('components.measuring.private.storage.e378d2')
                    : uiText('memories.physical.usage.measurement.unavailable.this.does.not.mean.zero.897010')}
              </p>
              <HistoryStorageCapacityStatus bytes={usage.data?.state === 'measured' ? usage.data.bytes : undefined} maxBytes={setting.policy.maxBytes} />
              {usage.data?.state === 'measured' && (
                <p style={{ fontSize: 12 }}>
                  {uiText('memories.measured.at.c05547')} {new Date(usage.data.observedAt).toLocaleString(UI_LOCALE)}
                  {uiText('memories.usage.may.have.changed.since.then.f1754d')}
                </p>
              )}
              <Button size="sm" variant="ghost" disabled={usage.isFetching || authLoading} onClick={() => void usage.refetch()}>
                {usage.isFetching ? uiText('components.measuring.storage.977643') : uiText('memories.refresh.storage.usage.417617')}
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
                    {uiText('components.screenshots.days.4e19cd')}
                    <input
                      aria-label={uiText('memories.screenshot.retention.in.days.70e3d7')}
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
                    {uiText('components.raw.text.days.012539')}
                    <input
                      aria-label={uiText('memories.text.retention.in.days.be7964')}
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
                    {uiText('components.storage.mib.339e8e')}
                    <input
                      aria-label={uiText('components.storage.limit.in.mib.3c34dd')}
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
                    {uiText('memories.save.retention.ab703d')}
                  </Button>
                </fieldset>
                <p style={{ fontSize: 12 }}>{uiText('memories.reducing.limits.removes.old.sources.during.the.next.automatic.343d69')}</p>
              </form>
              <label style={{ display: 'block', fontSize: 12 }}>
                {uiText('memories.excluded.apps.identifiers.one.per.line.57e744')}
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
                {uiText('memories.excluded.domains.one.per.line.c57a78')}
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
            <summary>{uiText('memories.read.budget.per.task.cdfbef')}</summary>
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
                  {uiText('components.read.calls.a9c59e')}
                  <input name="maxReadCalls" type="number" min={1} max={2000} step={1} required defaultValue={setting.policy.maxReadCalls} style={inputStyle} />
                </label>
                <label>
                  {uiText('components.text.characters.b26226')}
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
                  {uiText('components.image.bytes.ea5009')}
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
                  {uiText('memories.save.budget.e3f410')}
                </Button>
              </fieldset>
              <p style={{ fontSize: 12 }}>{uiText('memories.repeated.reads.also.count.changing.policy.invalidates.authorization.for.df983e')}</p>
            </form>
          </details>
          {editable && (
            <Button size="sm" variant="ghost" disabled={run.isPending || !query.data?.automation.canProcess} onClick={() => run.mutate({ projectId })}>
              {run.isPending ? uiText('components.processing.53acce') : uiText('components.process.pending.sources.8cd97d')}
            </Button>
          )}
          <details style={{ marginTop: 12 }}>
            <summary>Chronicles ({query.data?.chronicles.length ?? 0})</summary>
            {query.data?.chronicles.map((item) => (
              <article key={item.id} style={{ marginTop: 12 }}>
                <strong>
                  {item.localDate} {uiText('memories.revision.d13413')} {item.revision}
                </strong>
                <p style={{ whiteSpace: 'pre-wrap' }}>{item.summary}</p>
                <small>
                  {item.sources.length} {uiText('components.sources.task.638b79')} {item.taskId}
                </small>
                {!!item.entries?.length && (
                  <details>
                    <summary>{uiText('memories.events.decisions.results.and.pending.work.5cc856')}</summary>
                    {item.entries.map((entry, index) => (
                      <div key={index} style={{ marginTop: 8 }}>
                        <strong>{chronicleEntryLabels[entry.kind]}</strong>
                        <p style={{ whiteSpace: 'pre-wrap' }}>{entry.text}</p>
                        <small>
                          {uiText('components.sources.adbf7d')} {entry.sourceIds.join(', ')}
                        </small>
                      </div>
                    ))}
                  </details>
                )}
                {item.evidence.some((source) => source.state !== 'available') && (
                  <InlineStatus compact>{uiText('memories.some.original.evidence.for.this.chronicle.expired.was.deleted.912625')}</InlineStatus>
                )}
                <details>
                  <summary>{uiText('memories.provenance.5ae87e')}</summary>
                  <div style={{ fontSize: 12, overflowWrap: 'anywhere', marginTop: 6 }}>
                    {uiText('components.processed.at.1b8ffb')} {item.createdAt}
                    <br />
                    {uiText('components.batch.a4a0fc')} {item.batchId}
                    <br />
                    {uiText('memories.agency.version.129962')} {item.agencyVersion}
                    <br />
                    {uiText('memories.prompt.version.8bd49b')} {item.promptVersion}
                  </div>
                  {item.sources.map((reference) => {
                    const evidence = item.evidence.find((source) => source.id === reference.id);
                    return (
                      <div key={reference.id} style={{ fontSize: 12, overflowWrap: 'anywhere', marginTop: 6 }}>
                        {reference.kind} · {reference.observedAt} ·{' '}
                        <span title={historyEvidenceStatus(evidence?.state).description}>{historyEvidenceStatus(evidence?.state).label}</span>
                        <br />
                        {uiText('components.source.72876e')} {reference.id}
                        <br />
                        SHA-256: {reference.hash}
                        {!projectId && evidence?.state === 'available' && (
                          <div style={{ marginTop: 6 }}>
                            <Button size="sm" variant="ghost" onClick={() => setSourceId(reference.id)}>
                              {uiText('memories.query.evidence.111734')}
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
            <summary>
              {uiText('memories.curation.runs.39d530')}
              {query.data?.batches.length ?? 0})
            </summary>
            {query.data?.batches.map((batch) => (
              <div key={batch.id}>
                {batch.purpose} · {batch.state} · {batch.attempts} {uiText('components.attempts.50dcac')}{' '}
                {batch.errorCode && (curationReasons[batch.errorCode] ?? batch.errorCode)}{' '}
                {editable && batch.errorCode === 'CURATION_POLICY_REAUTHORIZATION_REQUIRED' && batch.attempts === 0 ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={reauthorize.isPending}
                    onClick={() => reauthorize.mutate({ id: batch.id, acknowledgeCurrentPolicy: true })}
                  >
                    {uiText('memories.authorize.under.current.policy.and.process.51863f')}
                  </Button>
                ) : (
                  editable &&
                  ['unknown', 'failed', 'partial'].includes(batch.state) && (
                    <Button size="sm" variant="ghost" disabled={retry.isPending} onClick={() => retry.mutate({ id: batch.id })}>
                      {uiText('components.check.and.resume.d06f99')}
                    </Button>
                  )
                )}
                <HistoryExecutionJournal batchId={batch.id} projectId={projectId} />
              </div>
            ))}
          </details>
          <details style={{ marginTop: 12 }}>
            <summary>
              {uiText('components.recent.sources.febc1e')}
              {query.data?.sources.length ?? 0})
            </summary>
            {query.data?.sources.map((item) => (
              <div key={item.id} style={{ marginTop: 6 }}>
                {item.localDate} · {item.kind} · <span title={historyEvidenceStatus(item.state).description}>{historyEvidenceStatus(item.state).label}</span>{' '}
                {!projectId && (
                  <Button size="sm" variant="ghost" onClick={() => setSourceId(item.id)}>
                    {uiText('memories.open.bf763d')}
                  </Button>
                )}
              </div>
            ))}
          </details>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <Button size="sm" variant="ghost" disabled={offset === 0 || query.isFetching} onClick={() => setOffset(Math.max(0, offset - 50))}>
              {uiText('memories.previous.page.070728')}
            </Button>
            <span style={{ fontSize: 12 }}>
              {uiText('memories.page.b3a7f9')} {Math.floor(offset / 50) + 1}
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={query.data?.nextOffset == null || query.isFetching}
              onClick={() => {
                if (query.data?.nextOffset != null) setOffset(query.data.nextOffset);
              }}
            >
              {uiText('components.oldest.records.f77de1')}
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
                {uiText('memories.close.source.fe464c')}
              </Button>
              <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 300, overflow: 'auto' }}>{sourceText}</pre>
              {!source.error && source.data?.screenshot && (
                <img
                  alt={uiText('components.selected.source.capture.455dd4')}
                  style={{ maxWidth: '100%' }}
                  src={`data:image/png;base64,${source.data.screenshot.data}`}
                />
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
