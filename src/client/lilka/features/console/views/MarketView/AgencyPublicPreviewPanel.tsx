import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgencyPublicPreview } from '@/server/lilka/marketplace-catalog/domain/agency-public-preview';
import styles from './AgencyPublicPreviewPanel.module.css';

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
    <section aria-label={uiText('console.public.agency.workflow.110395')} className={styles.workflow}>
      <h3 className={styles.heading}>{uiText('console.public.workflow.06cf2d')}</h3>
      <dl className={styles.metaList}>
        <dt>{uiText('components.objective.fb097b')}</dt>
        <dd className={styles.metaValue}>{preview.objective ?? unavailable}</dd>
        <dt>{uiText('console.expected.input.71b890')}</dt>
        <dd className={styles.metaValue}>{preview.input ?? unavailable}</dd>
        <dt>{uiText('console.expected.output.a156f4')}</dt>
        <dd className={styles.metaValue}>
          {preview.output ?? unavailable}
          {preview.outputFormat ? uiText('console.format.6c1389', { value0: preview.outputFormat }) : ''}
        </dd>
        <dt>{uiText('console.roles.0680da')}</dt>
        <dd className={styles.metaValue}>{preview.roles.join(', ') || unavailable}</dd>
        <dt>{uiText('console.declared.dependencies.and.capabilities.310d68')}</dt>
        <dd className={styles.metaValue}>{preview.requirements.join(', ') || unavailable}</dd>
      </dl>
      <Text as="p" tone="muted" className={styles.hint}>
        {uiText('console.steps.and.relationships.declared.in.the.package.execution.may.ffcb87')}
      </Text>
      {preview.steps.length ? (
        <ol className={styles.steps}>
          {preview.steps.map((step, index) => (
            <li key={`${index}:${step.name}`}>
              <details className={styles.stepDetails}>
                <summary className={styles.summary}>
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
        <summary className={styles.summary}>{uiText('components.example.task.and.result.3c0065')}</summary>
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
