import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { historyPersonalCacheHash } from '../historyPersonalCache';

export function HistoryExecutionJournal({ batchId, projectId }: { batchId: string; projectId?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Button size="sm" variant="ghost" onClick={() => setOpen((value) => !value)}>
        {open ? uiText('memories.close.events.58c444') : uiText('memories.view.execution.events.4aa5c1')}
      </Button>
      {open && <JournalPage key={`${projectId ?? 'user'}:${batchId}`} batchId={batchId} projectId={projectId} />}
    </div>
  );
}

function JournalPage({ batchId, projectId }: { batchId: string; projectId?: string }) {
  const { user, isLoading: authLoading } = useAuth();
  const [cursor, setCursor] = useState<{ traceId: string; sequence: number }>();
  const query = trpc.historyRouter.executionJournal.useQuery(
    { batchId, projectId, cursor },
    { enabled: !authLoading, queryKeyHashFn: historyPersonalCacheHash(user), gcTime: 0, staleTime: 0 },
  );
  return (
    <section aria-label={uiText('components.curation.events.b0ee7c')} style={{ marginTop: 8 }}>
      <small>{uiText('memories.execution.journal.prompts.images.and.tool.contents.are.not.55a82b')}</small>
      {query.isLoading && <p role="status">{uiText('memories.loading.events.59f664')}</p>}
      {query.isError && <p role="alert">{uiText('memories.could.not.query.events.check.access.and.try.again.a3e033')}</p>}
      {!query.isError && query.data && (
        <>
          {query.data.events.length === 0 && <p>{uiText('memories.no.events.recorded.on.this.page.e261dd')}</p>}
          <ol>
            {query.data.events.map((event) => (
              <li key={event.id} style={{ overflowWrap: 'anywhere' }}>
                {event.type} · {event.occurredAt}
                <br />
                <small>
                  {uiText('components.task.ff0860')} {event.taskId} {uiText('memories.run.939115')} {event.traceId} {uiText('memories.sequence.eb8463')}{' '}
                  {event.sequence}
                </small>
              </li>
            ))}
          </ol>
          {query.data.nextCursor && (
            <Button size="sm" variant="ghost" onClick={() => setCursor(query.data!.nextCursor!)}>
              {uiText('memories.next.events.726415')}
            </Button>
          )}
        </>
      )}
      <Button
        size="sm"
        variant="ghost"
        disabled={query.isFetching}
        onClick={() => {
          setCursor(undefined);
          void query.refetch();
        }}
      >
        {uiText('memories.refresh.from.the.beginning.0ef36a')}
      </Button>
    </section>
  );
}
