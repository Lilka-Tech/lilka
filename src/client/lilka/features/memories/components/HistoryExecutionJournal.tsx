import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { trpc } from '@/client/lilka/service';
import { historyPersonalCacheHash } from '../historyPersonalCache';

export function HistoryExecutionJournal({ batchId, projectId }: { batchId: string; projectId?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Button size="sm" variant="ghost" onClick={() => setOpen((value) => !value)}>
        {open ? 'Fechar eventos' : 'Ver eventos da execução'}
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
    <section aria-label="Eventos da curadoria" style={{ marginTop: 8 }}>
      <small>Journal da execução. Prompts, imagens e conteúdo das ferramentas não são incluídos nesta listagem.</small>
      {query.isLoading && <p role="status">Carregando eventos…</p>}
      {query.isError && <p role="alert">Não foi possível consultar os eventos. Verifique o acesso e tente novamente.</p>}
      {!query.isError && query.data && (
        <>
          {query.data.events.length === 0 && <p>Nenhum evento registrado nesta página.</p>}
          <ol>
            {query.data.events.map((event) => (
              <li key={event.id} style={{ overflowWrap: 'anywhere' }}>
                {event.type} · {event.occurredAt}
                <br />
                <small>
                  Tarefa: {event.taskId} · execução: {event.traceId} · sequência: {event.sequence}
                </small>
              </li>
            ))}
          </ol>
          {query.data.nextCursor && (
            <Button size="sm" variant="ghost" onClick={() => setCursor(query.data!.nextCursor!)}>
              Próximos eventos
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
        Atualizar desde o início
      </Button>
    </section>
  );
}
