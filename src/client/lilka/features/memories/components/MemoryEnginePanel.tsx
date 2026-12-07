import { useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t } from '@/client/lilka/i18n';
import { projectHarnessPath } from '@/client/lilka/lib/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';
import { MemoryCandidateInputSchema } from '@/server/lilka/memories/domain/memory-candidate.types';
import { MemoryEngineDocumentSchema } from '@/server/lilka/memories/domain/memory-engine.types';
import type { NativeMemoryTargetInput } from '@/server/lilka/memories/inbound/dtos/memory.dto';
import { LearningSignalsPanel } from './LearningSignalsPanel';
import { MemorySection } from './MemorySection';

const pretty = (value: unknown) => JSON.stringify(value, null, 2);
const editorId = 'memory-engine-draft-editor';
const codeStyle = { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 11, maxHeight: 300, overflow: 'auto', margin: 0 } as const;
export function MemoryEnginePanel({ target, editable = true }: { target: NativeMemoryTargetInput; editable?: boolean }) {
  const settings = trpc.userSettingsRouter.queryUserSettings.useQuery();
  const principal = settings.data?.activeAccountId ?? settings.data?.id;
  if (!principal) return null;
  return (
    <MemoryEngineScopePanel
      key={`${target.scopeType}:${target.projectId}:${principal}`}
      target={{ ...target, expectedPrincipal: principal }}
      editable={editable}
    />
  );
}
function MemoryEngineScopePanel({ target, editable }: { target: NativeMemoryTargetInput; editable: boolean }) {
  const utils = trpc.useUtils();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const active = trpc.memoryEngineRouter.readEngine.useQuery(target);
  const revisions = trpc.memoryEngineRouter.listEngineRevisions.useQuery(target);
  const [rollbackRevision, setRollbackRevision] = useState('');
  const drafts = trpc.memoryEngineRouter.listEngineDrafts.useQuery(target);
  const migration = trpc.memoryEngineRouter.previewEngineMigration.useQuery(target);
  const sharing = trpc.memoryEngineRouter.engineSyncStatus.useQuery(target);
  const domains = trpc.memoryEngineRouter.listMemoryDomains.useQuery(target);
  const skills = trpc.skillRouter.querySkills.useQuery({ metadataOnly: true }, { enabled: target.scopeType === 'project' });
  const [offset, setOffset] = useState(0);
  const [candidateState, setCandidateState] = useState<'pending' | 'consolidated' | 'discarded' | 'awaiting-resolution' | ''>('');
  const candidates = trpc.memoryEngineRouter.listEngineCandidates.useQuery({
    ...target,
    offset,
    limit: 30,
    ...(candidateState ? { state: candidateState } : {}),
  });
  const [draftId, setDraftId] = useState('');
  const [pendingDraftId, setPendingDraftId] = useState<string | null>(null);
  const [legacyAgency, setLegacyAgency] = useState('');
  const selected = drafts.data?.find((draft) => draft.id === draftId);
  const [documentText, setDocumentText] = useState('');
  const [dirty, setDirty] = useState(false);
  const [localError, setLocalError] = useState('');
  const [proposalId, setProposalId] = useState('');
  const [domainName, setDomainName] = useState('');
  const [domainSkills, setDomainSkills] = useState<string[]>([]);
  const evaluations = trpc.memoryEngineRouter.listEngineEvaluations.useQuery(
    { ...target, draftId: draftId || '00000000-0000-4000-8000-000000000000' },
    { enabled: Boolean(draftId) },
  );
  const validEvaluation = evaluations.data?.find(
    (evaluation) => evaluation.draftDigest === selected?.digest && evaluation.draftRevision === selected?.revision && evaluation.passed,
  );
  const refresh = () => Promise.all([utils.memoryEngineRouter.invalidate(), utils.improvementRouter.queryProposals.invalidate()]);
  const resolveCandidate = trpc.memoryEngineRouter.resolveEngineCandidate.useMutation({
    onSuccess: () => {
      if (mounted.current) void refresh();
    },
  });
  const reviewCandidate = (candidate: NonNullable<typeof candidates.data>['records'][number], resolution: 'retry' | 'discard') => {
    let revisedInput: NonNullable<NonNullable<typeof candidates.data>['records'][number]['input']> | undefined;
    if (resolution === 'retry' && candidate.input) {
      const text = window.prompt(t('memory.engine.reviewCandidate'), pretty(candidate.input));
      if (text === null) return;
      try {
        revisedInput = MemoryCandidateInputSchema.parse(JSON.parse(text));
      } catch (error) {
        setLocalError(String(error));
        return;
      }
    }
    resolveCandidate.mutate({ ...target, id: candidate.id, expectedRevision: candidate.revision, resolution, ...(revisedInput ? { revisedInput } : {}) });
  };
  const rollback = trpc.memoryEngineRouter.createEngineRollbackDraft.useMutation({
    onSuccess: (draft) => {
      if (!mounted.current) return;
      setDraftId(draft.id);
      setDirty(false);
      void refresh();
    },
  });
  const create = trpc.memoryEngineRouter.createEngineDraft.useMutation({
    onSuccess: (draft) => {
      if (!mounted.current) return;
      setDraftId(draft.id);
      setDirty(false);
      void refresh();
    },
  });
  const update = trpc.memoryEngineRouter.updateEngineDraft.useMutation({
    onSuccess: () => {
      if (!mounted.current) return;
      setDirty(false);
      void refresh();
    },
  });
  const evaluate = trpc.memoryEngineRouter.evaluateEngineDraft.useMutation({
    onSuccess: () => {
      if (mounted.current) void refresh();
    },
  });
  const propose = trpc.memoryEngineRouter.proposeEngineActivation.useMutation({
    onSuccess: (proposal) => {
      if (!mounted.current) return;
      setProposalId(proposal.id);
      void refresh();
    },
  });
  const configure = trpc.memoryEngineRouter.configureEngine.useMutation({
    onSuccess: () => {
      if (mounted.current) void refresh();
    },
  });
  const migrate = trpc.memoryEngineRouter.migrateEngineConfiguration.useMutation({
    onSuccess: (preview) => {
      if (!mounted.current) return;
      if (preview.checkpoint?.draftId) setDraftId(preview.checkpoint.draftId);
      void refresh();
    },
  });
  const sync = trpc.memoryEngineRouter.syncEngine.useMutation({
    onSuccess: () => {
      if (mounted.current) void refresh();
    },
  });
  const resolve = trpc.memoryEngineRouter.resolveEngineConflict.useMutation({
    onSuccess: () => {
      if (mounted.current) void refresh();
    },
  });
  const domain = trpc.memoryEngineRouter.saveMemoryDomain.useMutation({
    onSuccess: () => {
      if (!mounted.current) return;
      setDomainName('');
      setDomainSkills([]);
      void refresh();
    },
  });
  useEffect(() => {
    if (!dirty) setDocumentText(selected ? pretty(selected.document) : '');
  }, [selected, dirty]);
  const save = () => {
    try {
      setLocalError('');
      const document = MemoryEngineDocumentSchema.parse(JSON.parse(documentText));
      if (selected) update.mutate({ ...target, draftId: selected.id, expectedRevision: selected.revision, document });
    } catch (error) {
      setLocalError(`${t('memory.engine.invalid')} ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const errors = [
    active.error,
    revisions.error,
    rollback.error,
    drafts.error,
    migration.error,
    sharing.error,
    candidates.error,
    resolveCandidate.error,
    domains.error,
    create.error,
    update.error,
    evaluate.error,
    propose.error,
    configure.error,
    migrate.error,
    sync.error,
    resolve.error,
    domain.error,
  ].filter(Boolean);
  const busy = [create, rollback, update, evaluate, propose, configure, migrate, sync, resolve, domain].some((operation) => operation.isPending);
  return (
    <>
      <MemorySection
        title={t('memory.engine.title')}
        defaultExpanded={false}
        subtitle={errors[0]?.message ?? (active.data ? `${active.data.definition.name} · v${active.data.revision.number}` : t('components.loading.bca482'))}
      >
        {errors.map((error, index) => (
          <InlineStatus key={`${index}:${error?.message}`} tone="error">
            {error?.message}
          </InlineStatus>
        ))}
        {localError ? <InlineStatus tone="error">{localError}</InlineStatus> : null}
        {!active.data ? (
          <InlineStatus>{t('components.loading.bca482')}</InlineStatus>
        ) : (
          <>
            <p>
              <strong>{t('memory.engine.active')}:</strong> {active.data.definition.name} · v{active.data.revision.number} · {active.data.revision.id}
            </p>
            <details>
              <summary>{t('memory.engine.config')}</summary>
              <pre style={codeStyle}>
                {pretty({
                  scope: active.data.binding.scope,
                  bindingRevision: active.data.binding.revision,
                  configuration: active.data.binding.configuration,
                  selection: active.data.revision.document.selection,
                  retrieval: active.data.revision.document.retrieval,
                })}
              </pre>
            </details>
            <label style={{ display: 'flex', gap: 8, marginBlock: 10 }}>
              <input
                type="checkbox"
                aria-label={t('memory.engine.enable')}
                checked={active.data.binding.configuration.enabled}
                disabled={!editable || busy}
                onChange={(event) =>
                  configure.mutate({
                    ...target,
                    expectedRevision: active.data!.binding.revision,
                    configuration: { ...active.data!.binding.configuration, enabled: event.target.checked },
                  })
                }
              />
              {t('memory.engine.enable')}
            </label>
            <details>
              <summary>{t('memory.engine.resources')}</summary>
              <pre style={codeStyle}>
                {pretty(
                  active.data.revision.document.stages.map((stage) => ({
                    stage: stage.kind,
                    executor: stage.executor,
                    modelRef: stage.modelRef ?? null,
                    agencyId: stage.options.agencyId ?? null,
                    options: stage.options,
                  })),
                )}
              </pre>
            </details>
          </>
        )}
        {migration.data ? (
          <section style={{ marginBlock: 12 }} aria-label={t('memory.engine.migration')}>
            <strong>{t('memory.engine.migration')}</strong>
            <p>{t('memory.engine.history')}</p>
            {migration.data.pending ? <InlineStatus tone="warning">{t('memory.engine.migrationPending')}</InlineStatus> : null}
            <details>
              <summary>{t('memory.engine.config')}</summary>
              <pre style={codeStyle}>{pretty(migration.data)}</pre>
            </details>
            {(!migration.data.checkpoint || migration.data.pending) && editable ? (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                {migration.data.agencies.length > 1 ? (
                  <select
                    className="lk-select"
                    aria-label={t('components.agency.0a20ba')}
                    value={legacyAgency}
                    onChange={(event) => setLegacyAgency(event.target.value)}
                  >
                    <option value="">{t('components.agency.0a20ba')}</option>
                    {migration.data.agencies.map((agency) => (
                      <option key={agency.id} value={agency.id}>
                        {agency.name}
                      </option>
                    ))}
                  </select>
                ) : null}
                {migration.data.agencies.length ? (
                  <Button
                    size="sm"
                    disabled={busy || (migration.data.agencies.length > 1 && !legacyAgency)}
                    onClick={() =>
                      migrate.mutate({
                        ...target,
                        expectedDigest: migration.data!.digest,
                        decision: 'preserve',
                        ...(legacyAgency ? { agencyId: legacyAgency } : {}),
                      })
                    }
                  >
                    {t('memory.engine.preserve')}
                  </Button>
                ) : null}
                <Button size="sm" disabled={busy} onClick={() => migrate.mutate({ ...target, expectedDigest: migration.data!.digest, decision: 'defaults' })}>
                  {t('memory.engine.defaults')}
                </Button>
              </div>
            ) : null}
          </section>
        ) : null}
        <section style={{ marginBlock: 12 }} aria-label={t('memory.engine.rollback')}>
          <label>
            {t('memory.engine.rollback')}{' '}
            <select
              className="lk-select"
              aria-label={t('memory.engine.rollback')}
              value={rollbackRevision}
              onChange={(event) => setRollbackRevision(event.target.value)}
            >
              <option value="">{t('memory.engine.active')}</option>
              {revisions.data
                ?.filter((revision) => revision.id !== active.data?.revision.id)
                .map((revision) => (
                  <option key={revision.id} value={revision.id}>
                    v{revision.number} · {revision.id}
                  </option>
                ))}
            </select>
          </label>
          {editable ? (
            <Button size="sm" disabled={busy || dirty || !rollbackRevision} onClick={() => rollback.mutate({ ...target, revisionId: rollbackRevision })}>
              {t('memory.engine.create')}
            </Button>
          ) : null}
          <p>{t('memory.engine.approval')}</p>
        </section>
        <section style={{ marginBlock: 12 }} aria-label={t('memory.engine.draft')}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              className="lk-select"
              aria-label={t('memory.engine.draft')}
              value={draftId}
              disabled={busy}
              onChange={(event) => {
                const next = event.target.value;
                if (busy) return;
                if (dirty) {
                  setPendingDraftId(next);
                  return;
                }
                setDraftId(next);
                setLocalError('');
                setProposalId('');
              }}
            >
              <option value="">{t('memory.engine.draft')}</option>
              {drafts.data?.map((draft) => (
                <option key={draft.id} value={draft.id}>
                  {draft.id} · r{draft.revision} · {draft.state}
                </option>
              ))}
            </select>
            {editable ? (
              <Button size="sm" disabled={busy || dirty || !active.data} onClick={() => create.mutate(target)}>
                {t('memory.engine.create')}
              </Button>
            ) : null}
          </div>
          {selected ? (
            <>
              <p>{t('memory.engine.approval')}</p>
              <label htmlFor={editorId}>
                {t('memory.engine.draft')} · r{selected.revision}
              </label>
              <textarea
                id={editorId}
                aria-label={t('memory.engine.draft')}
                className="lk-input"
                style={{ width: '100%', minHeight: 260, fontFamily: 'monospace', marginBlock: 8 }}
                value={documentText}
                readOnly={!editable || busy || selected.state !== 'draft'}
                onChange={(event) => {
                  setDocumentText(event.target.value);
                  setDirty(true);
                  setProposalId('');
                }}
              />
              <details>
                <summary>{t('memory.engine.comparison')}</summary>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,220px),1fr))', gap: 12 }}>
                  <pre style={codeStyle}>{pretty(active.data?.revision.document)}</pre>
                  <pre style={codeStyle}>{documentText}</pre>
                </div>
              </details>
              {editable ? (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBlock: 10 }}>
                  <Button size="sm" disabled={busy || !dirty || selected.state !== 'draft'} onClick={save}>
                    {t('memory.engine.save')}
                  </Button>
                  <Button size="sm" disabled={busy || dirty || selected.state !== 'draft'} onClick={() => evaluate.mutate({ ...target, draftId: selected.id })}>
                    {t('memory.engine.evaluate')}
                  </Button>
                  <Button
                    size="sm"
                    disabled={busy || dirty || !validEvaluation || selected.state !== 'draft'}
                    onClick={() => propose.mutate({ ...target, draftId: selected.id })}
                  >
                    {t('memory.engine.propose')}
                  </Button>
                </div>
              ) : null}
              {evaluations.data?.map((evaluation) => (
                <details key={evaluation.id}>
                  <summary>
                    {t('memory.engine.evaluation')} · {evaluation.passed ? '✓' : '✗'} · {evaluation.fixtureVersion}
                    {evaluation.draftDigest !== selected.digest ? ' · stale' : ''}
                  </summary>
                  <pre style={codeStyle}>{pretty(evaluation)}</pre>
                </details>
              ))}
              {proposalId ? (
                <a
                  href={
                    target.projectId
                      ? projectHarnessPath(target.projectId, { section: 'harness-improvements', proposal: proposalId })
                      : `/projects?view=console&section=improvements&proposal=${proposalId}`
                  }
                >
                  {t('components.improvements.944ffb')} · {proposalId}
                </a>
              ) : null}
            </>
          ) : null}
        </section>
        <section aria-label={t('memory.engine.candidates')}>
          <strong>{t('memory.engine.candidates')}</strong>
          <select
            className="lk-select"
            aria-label={t('memory.engine.candidates')}
            value={candidateState}
            onChange={(event) => {
              setCandidateState(event.target.value as typeof candidateState);
              setOffset(0);
            }}
          >
            <option value="">{t('components.all.8a3c34')}</option>
            {['pending', 'consolidated', 'discarded', 'awaiting-resolution'].map((state) => (
              <option key={state} value={state}>
                {state}
              </option>
            ))}
          </select>
          {candidates.data?.records.length ? (
            candidates.data.records.map((candidate) => (
              <details key={candidate.id}>
                <summary>
                  {candidate.input?.title ?? candidate.id} · {candidate.input?.kind ?? ''} · {candidate.state}
                </summary>
                <pre style={codeStyle}>{pretty(candidate)}</pre>
                {candidate.state === 'awaiting-resolution' && editable ? (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button size="sm" disabled={resolveCandidate.isPending} onClick={() => reviewCandidate(candidate, 'retry')}>
                      {t('memory.engine.retryCandidate')}
                    </Button>
                    <Button size="sm" disabled={resolveCandidate.isPending} onClick={() => reviewCandidate(candidate, 'discard')}>
                      {t('memory.engine.discardCandidate')}
                    </Button>
                  </div>
                ) : null}
              </details>
            ))
          ) : (
            <p>{t('memory.engine.empty')}</p>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <Button size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 30))}>
              {t('memory.engine.previous')}
            </Button>
            <span>
              {candidates.data?.total ? offset + 1 : 0} / {candidates.data?.total ?? 0}
            </span>
            <Button size="sm" disabled={offset + 30 >= (candidates.data?.total ?? 0)} onClick={() => setOffset(offset + 30)}>
              {t('memory.engine.next')}
            </Button>
          </div>
        </section>
        {target.scopeType === 'project' ? (
          <section style={{ marginBlock: 12 }} aria-label={t('memory.engine.domains')}>
            <strong>{t('memory.engine.domains')}</strong>
            {domains.data?.map((item) => (
              <details key={item.id}>
                <summary>
                  {item.name} · r{item.revision}
                </summary>
                <pre style={codeStyle}>{pretty(item)}</pre>
              </details>
            ))}
            {editable ? (
              <>
                <input
                  className="lk-input"
                  aria-label={t('memory.engine.domains')}
                  value={domainName}
                  onChange={(event) => setDomainName(event.target.value)}
                />
                {skills.data
                  ?.filter((skill) => skill.originProjectId === target.projectId)
                  .map((skill) => (
                    <label key={skill.id} style={{ display: 'block' }}>
                      <input
                        type="checkbox"
                        checked={domainSkills.includes(skill.id)}
                        onChange={(event) => setDomainSkills(event.target.checked ? [...domainSkills, skill.id] : domainSkills.filter((id) => id !== skill.id))}
                      />{' '}
                      {skill.name}
                    </label>
                  ))}
                <Button
                  size="sm"
                  disabled={busy || !domainName.trim()}
                  onClick={() => domain.mutate({ ...target, name: domainName, skillIds: domainSkills, expectedRevision: 0 })}
                >
                  {t('memory.engine.save')}
                </Button>
              </>
            ) : null}
          </section>
        ) : null}
        <section style={{ marginTop: 12 }}>
          <strong>{t('memory.engine.sync')}</strong>
          <details>
            <summary>{t('memory.engine.config')}</summary>
            <pre style={codeStyle}>{pretty(sharing.data)}</pre>
          </details>
          {sharing.data?.requiresReview && sharing.data.draftId ? (
            <Button
              size="sm"
              disabled={busy || dirty}
              onClick={() => {
                setDraftId(sharing.data!.draftId!);
                setDirty(false);
              }}
            >
              {t('memory.engine.draft')} · {sharing.data.draftId}
            </Button>
          ) : null}
          {editable ? (
            <Button size="sm" disabled={busy || !sharing.data?.enabled} onClick={() => sync.mutate(target)}>
              {t('memory.engine.refresh')}
            </Button>
          ) : null}
          {sharing.data?.conflict ? (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 8 }}>
                <pre style={codeStyle}>{sharing.data.conflict.database}</pre>
                <pre style={codeStyle}>{sharing.data.conflict.file}</pre>
              </div>
              {editable && active.data ? (
                <div style={{ display: 'flex', gap: 8 }}>
                  {(['database', 'file'] as const).map((resolution) => (
                    <Button
                      key={resolution}
                      size="sm"
                      disabled={busy}
                      onClick={() => resolve.mutate({ ...target, resolution, expectedBindingRevision: active.data!.binding.revision })}
                    >
                      {resolution}
                    </Button>
                  ))}
                </div>
              ) : null}
            </>
          ) : null}
        </section>
      </MemorySection>
      <ConfirmDialog
        isOpen={pendingDraftId !== null}
        title={t('memory.engine.draft')}
        message={t('memory.native.discard')}
        variant="primary"
        onConfirm={() => {
          if (pendingDraftId !== null) {
            setDraftId(pendingDraftId);
            setDirty(false);
            setLocalError('');
            setProposalId('');
          }
          setPendingDraftId(null);
        }}
        onCancel={() => setPendingDraftId(null)}
      />
      <LearningSignalsPanel target={target} />
    </>
  );
}
