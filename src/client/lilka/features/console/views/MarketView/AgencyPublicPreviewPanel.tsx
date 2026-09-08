import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import type { AgencyPublicPreview } from '@/server/lilka/marketplace-catalog/domain/agency-public-preview';

export function AgencyPublicPreviewPanel({ catalogId, version }: { catalogId?: string; version?: string }) {
  if (!catalogId || !version) return <InlineStatus>Os detalhes públicos do fluxo não estão disponíveis neste catálogo.</InlineStatus>;
  return <VerifiedAgencyPreview catalogId={catalogId} version={version} />;
}

function VerifiedAgencyPreview({ catalogId, version }: { catalogId: string; version: string }) {
  const query = trpc.marketplaceCatalogRouter.previewMarketplaceAgency.useQuery({ id: catalogId, version }, { staleTime: 60_000, retry: false });
  if (query.isPending) return <InlineStatus>Carregando o fluxo do pacote verificado…</InlineStatus>;
  if (query.isError)
    return (
      <InlineStatus tone="error">
        Não foi possível verificar o fluxo deste pacote.{' '}
        <Button size="sm" variant="ghost" onClick={() => void query.refetch()}>
          Tentar novamente
        </Button>
      </InlineStatus>
    );
  return query.data ? <AgencyPublicWorkflow preview={query.data} /> : null;
}

export function AgencyPublicWorkflow({ preview }: { preview: AgencyPublicPreview }) {
  const unavailable = 'Não informado pelo autor.';
  return (
    <section aria-label="Fluxo público da agência" style={{ display: 'grid', gap: 12, minWidth: 0, overflowWrap: 'anywhere' }}>
      <h3 style={{ margin: 0 }}>Fluxo público</h3>
      <dl style={{ margin: 0, display: 'grid', gap: 6 }}>
        <dt>Objetivo</dt>
        <dd style={{ margin: 0 }}>{preview.objective ?? unavailable}</dd>
        <dt>Entrada esperada</dt>
        <dd style={{ margin: 0 }}>{preview.input ?? unavailable}</dd>
        <dt>Saída esperada</dt>
        <dd style={{ margin: 0 }}>
          {preview.output ?? unavailable}
          {preview.outputFormat ? ` Formato: ${preview.outputFormat}.` : ''}
        </dd>
        <dt>Papéis</dt>
        <dd style={{ margin: 0 }}>{preview.roles.join(', ') || unavailable}</dd>
        <dt>Dependências e capacidades declaradas</dt>
        <dd style={{ margin: 0 }}>{preview.requirements.join(', ') || unavailable}</dd>
      </dl>
      <p style={{ margin: 0, color: 'var(--lk-fg-3)' }}>
        Etapas e relações declaradas no pacote. A execução pode seguir condições e retornos configurados pelo autor.
      </p>
      {preview.steps.length ? (
        <ol style={{ margin: 0, paddingLeft: 24, display: 'grid', gap: 8 }}>
          {preview.steps.map((step, index) => (
            <li key={`${index}:${step.name}`}>
              <details style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 10 }}>
                <summary style={{ cursor: 'pointer' }}>
                  <strong>{step.name}</strong>
                  {step.role ? ` · ${step.role}` : ''}
                </summary>
                <p>{step.description ?? unavailable}</p>
                <p>
                  Ordem declarada: {step.order + 1}
                  {step.parent ? ` · Dentro de: ${step.parent}` : ''}
                </p>
                {step.next.length > 0 && <p>Segue para → {step.next.join(', ')}</p>}
                {step.returnsTo && <p>Retorno configurado → {step.returnsTo}</p>}
              </details>
            </li>
          ))}
        </ol>
      ) : (
        <InlineStatus>As etapas públicas não foram informadas. Nenhum fluxo ilustrativo foi criado.</InlineStatus>
      )}
      {preview.truncated && <InlineStatus>Este pacote excede o limite de detalhes do preview; o fluxo exibido está incompleto.</InlineStatus>}
      <details>
        <summary style={{ cursor: 'pointer' }}>Exemplo de tarefa e resultado</summary>
        {preview.example ? (
          <>
            <p>Exemplo de entrada: {preview.example.input}</p>
            <p>Resultado esperado no exemplo: {preview.example.output}</p>
          </>
        ) : (
          <p>O autor não forneceu um exemplo público de entrada e resultado.</p>
        )}
      </details>
    </section>
  );
}
