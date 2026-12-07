import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgencyPublicPreview } from '@/server/lilka/marketplace-catalog/domain/agency-public-preview';
import { Text } from '@/client/lilka/components/ui/text';

export function AgencyPublicPreviewPanel({ catalogId, version }: { catalogId?: string; version?: string }) {
  if (!catalogId || !version) return <InlineStatus>{uiText('console.public.workflow.details.are.not.available.in.this.catalog.14d2c2')}</InlineStatus>;
  return <VerifiedAgencyPreview catalogId={catalogId} version={version} />;
}

function VerifiedAgencyPreview({ catalogId, version }: { catalogId: string; version: string }) {
  const query = trpc.marketplaceCatalogRouter.previewMarketplaceAgency.useQuery({ id: catalogId, version }, { staleTime: 60_000, retry: false });
  if (query.isPending) return <InlineStatus>{uiText('console.loading.the.verified.package.workflow.0dd625')}</InlineStatus>;
  if (query.isError)
    return (
      <InlineStatus tone="error">
        {uiText('console.could.not.verify.this.package.s.workflow.47f7ca')}{' '}
        <Button size="sm" variant="ghost" onClick={() => void query.refetch()}>
          {uiText('components.try.again.04fc24')}
        </Button>
      </InlineStatus>
    );
  return query.data ? <AgencyPublicWorkflow preview={query.data} /> : null;
}

export function AgencyPublicWorkflow({ preview }: { preview: AgencyPublicPreview }) {
  const unavailable = uiText('console.not.provided.by.the.author.e1edc5');
  return (
    <section aria-label={uiText('console.public.agency.workflow.110395')} style={{ display: 'grid', gap: 12, minWidth: 0, overflowWrap: 'anywhere' }}>
      <h3 style={{ margin: 0 }}>{uiText('console.public.workflow.06cf2d')}</h3>
      <dl style={{ margin: 0, display: 'grid', gap: 6 }}>
        <dt>{uiText('components.objective.fb097b')}</dt>
        <dd style={{ margin: 0 }}>{preview.objective ?? unavailable}</dd>
        <dt>{uiText('console.expected.input.71b890')}</dt>
        <dd style={{ margin: 0 }}>{preview.input ?? unavailable}</dd>
        <dt>{uiText('console.expected.output.a156f4')}</dt>
        <dd style={{ margin: 0 }}>
          {preview.output ?? unavailable}
          {preview.outputFormat ? uiText('console.format.6c1389', { value0: preview.outputFormat }) : ''}
        </dd>
        <dt>{uiText('console.roles.0680da')}</dt>
        <dd style={{ margin: 0 }}>{preview.roles.join(', ') || unavailable}</dd>
        <dt>{uiText('console.declared.dependencies.and.capabilities.310d68')}</dt>
        <dd style={{ margin: 0 }}>{preview.requirements.join(', ') || unavailable}</dd>
      </dl>
      <Text as="p" tone="muted" style={{ margin: 0 }}>{uiText('console.steps.and.relationships.declared.in.the.package.execution.may.ffcb87')}</Text>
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
                  {uiText('components.declared.order.fb931b')} {step.order + 1}
                  {step.parent ? uiText('console.inside.238a9b', { value0: step.parent }) : ''}
                </p>
                {step.next.length > 0 && (
                  <p>
                    {uiText('console.continues.to.2fa27a')} {step.next.join(', ')}
                  </p>
                )}
                {step.returnsTo && (
                  <p>
                    {uiText('components.configured.return.eef9e2')} {step.returnsTo}
                  </p>
                )}
              </details>
            </li>
          ))}
        </ol>
      ) : (
        <InlineStatus>{uiText('console.public.steps.were.not.provided.no.illustrative.workflow.was.0385d5')}</InlineStatus>
      )}
      {preview.truncated && <InlineStatus>{uiText('console.this.package.exceeds.the.preview.detail.limit.the.displayed.04a2b9')}</InlineStatus>}
      <details>
        <summary style={{ cursor: 'pointer' }}>{uiText('components.example.task.and.result.3c0065')}</summary>
        {preview.example ? (
          <>
            <p>
              {uiText('console.sample.input.c954cf')} {preview.example.input}
            </p>
            <p>
              {uiText('components.expected.example.result.6e0b5d')} {preview.example.output}
            </p>
          </>
        ) : (
          <p>{uiText('console.the.author.did.not.provide.a.public.input.and.8cfb80')}</p>
        )}
      </details>
    </section>
  );
}
