import { useNavigate } from 'react-router-dom';
import { type CSSProperties, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';

const stackStyle: CSSProperties = { display: 'grid', gap: 16, maxWidth: 920 };

const listItemStyle: CSSProperties = {
  padding: '10px 12px',
  borderRadius: 8,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  fontSize: 12,
  lineHeight: 1.45,
};

const sectionSummaryStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--lk-fg-2)',
  margin: 0,
};

const chronicleEntryLabels = {
  event: uiText('components.event.b74b37'),
  decision: uiText('memories.decision.3d31f8'),
  outcome: uiText('components.result.c7589d'),
  pending: uiText('memories.pending.issue.6cee3f'),
};

export function HarnessChroniclesContent() {
  const navigate = useNavigate();
  const { projectId } = useActiveProject();
  const [chronicleModelId, setChronicleModelId] = useState('');
  const models = trpc.modelRouter.queryModels.useQuery();
  const configure = trpc.historyRouter.configure.useMutation({ onSuccess: () => void query.refetch() });
  const [offset, setOffset] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: project switches reset pagination.
  useEffect(() => {
    setOffset(0);
  }, [projectId]);

  const query = trpc.historyRouter.overview.useQuery(
    { projectId, offset },
    { enabled: Boolean(projectId), staleTime: 0, refetchInterval: offset === 0 ? 15_000 : false },
  );

  useEffect(() => { setChronicleModelId(query.data?.setting.chronicleModelId ?? ''); }, [query.data?.setting.chronicleModelId, projectId]);

  if (!projectId) return null;

  const chronicles = query.data?.chronicles ?? [];

  return (
    <section style={stackStyle} aria-label={uiText('projects.harness.chronicles.listing.a1b2de')}>
      <fieldset disabled={configure.isPending || query.isLoading} style={{ display: 'grid', gap: 10, minWidth: 0 }}>
        <legend>{uiText('qa.chronicle.runtime')}</legend>
        <p>{uiText('qa.chronicle.binding.help')}</p>
        <select aria-label={uiText('qa.chronicle.runtime')} value={chronicleModelId} onChange={(event) => setChronicleModelId(event.target.value)}>
          <option value="">{uiText('qa.chronicle.select.model')}</option>
          {(models.data ?? []).flatMap((model) => typeof model.id === 'string' && typeof model.name === 'string' ? [<option key={model.id} value={model.id} disabled={model.supportsTools !== true}>{model.name}{model.supportsTools !== true ? ` · ${uiText('qa.chronicle.tools.required')}` : ''}</option>] : [])}
        </select>
        <Button disabled={!chronicleModelId || chronicleModelId === query.data?.setting.chronicleModelId || configure.isPending} onClick={() => configure.mutate({ projectId, chronicleModelId, processingDisclosureAccepted: false })}>{uiText('history.controls.save')}</Button>
        {configure.error ? <InlineStatus tone="error">{configure.error.message}</InlineStatus> : null}
        {models.error ? <InlineStatus tone="error">{models.error.message}</InlineStatus> : null}
      </fieldset>
      {query.isLoading ? <InlineStatus compact>{uiText('memories.loading.settings.3be2d1')}</InlineStatus> : null}

      <div style={{ display: 'grid', gap: 10 }}>
        <h3 style={sectionSummaryStyle}>{uiText('harness.chronicles.count', { count: chronicles.length })}</h3>
        {chronicles.map((item) => (
          <article key={item.id} style={listItemStyle}>
            <strong>
              {item.localDate} {uiText('memories.revision.d13413')} {item.revision}
            </strong>
            <p style={{ whiteSpace: 'pre-wrap', margin: '8px 0' }}>{item.summary}</p>
            <small style={{ color: 'var(--lk-fg-3)' }}>
              {item.sources.length} {uiText('components.sources.task.638b79')} {item.taskId}
            </small>
            {!!item.entries?.length && (
              <details style={{ marginTop: 8 }}>
                <summary style={{ ...sectionSummaryStyle, cursor: 'pointer', listStyle: 'none' }}>
                  {uiText('memories.events.decisions.results.and.pending.work.5cc856')}
                </summary>
                {item.entries.map((entry, index) => (
                  <div key={index} style={{ marginTop: 8 }}>
                    <strong>{chronicleEntryLabels[entry.kind]}</strong>
                    <p style={{ whiteSpace: 'pre-wrap', margin: '4px 0' }}>{entry.text}</p>
                    <small style={{ color: 'var(--lk-fg-3)' }}>
                      {uiText('components.sources.adbf7d')} {entry.sourceIds.join(', ')}
                    </small>
                  </div>
                ))}
              </details>
            )}
            {item.evidence.some((source) => source.state !== 'available') ? (
              <InlineStatus compact style={{ marginTop: 8 }}>
                {uiText('memories.some.original.evidence.for.this.chronicle.expired.was.deleted.912625')}
              </InlineStatus>
            ) : null}
          </article>
        ))}
        {!query.isLoading && !query.isError && !chronicles.length ? (
          <p style={{ margin: 0, fontSize: 12, color: 'var(--lk-fg-3)' }}>{uiText('projects.no.chronicles.recorded.yet.a1b2d9')} <Button size="sm" onClick={() => navigate(`/projects/${projectId}/harness/resources/memories`)}>{uiText('projects.memories.51bd01')}</Button></p>
        ) : null}
      </div>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button size="sm" variant="ghost" disabled={offset === 0 || query.isFetching} onClick={() => setOffset(Math.max(0, offset - 50))}>
          {uiText('memories.previous.page.070728')}
        </Button>
        <span style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>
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

      <div>{query.error ? <InlineStatus tone="error">{query.error.message} <Button size="sm" onClick={() => void query.refetch()}>{uiText('components.try.again.04fc24')}</Button></InlineStatus> : null}</div>
    </section>
  );
}
