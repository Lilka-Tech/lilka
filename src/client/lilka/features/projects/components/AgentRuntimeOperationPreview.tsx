import { Grid } from '@/client/lilka/components/ui/layout';
import { t as uiText } from '@/client/lilka/i18n';

type RuntimeOperationPreviewInput = {
  operation: string;
  source: string | null;
  status: string;
  diagnostics: Array<{ code: string; message: string }>;
  contract?: unknown;
  contractReason?: string;
  materialization?: unknown;
  executionLimits?: unknown;
  completionProbabilityThreshold?: number;
};

function safePreview(value: unknown): string {
  return JSON.stringify(value, (key, item) => (/api[-_]?key|authorization|secret|token|password/i.test(key) ? '<redacted>' : item), 2) ?? '';
}

export function AgentRuntimeOperationPreview({ operation }: { operation: RuntimeOperationPreviewInput }) {
  const contract = operation.contract as { providerNeutral?: unknown; wire?: unknown; normalization?: unknown } | undefined;
  return (
    <details style={{ gridColumn: '1 / -1', minWidth: 0 }}>
      <summary>{uiText('operational.inspectContract')}</summary>
      <Grid gap={8} style={{ marginTop: 8 }}>
        {contract ? (
          <>
            <PreviewBlock title={uiText('operational.neutralRequest')} value={contract.providerNeutral} />
            <PreviewBlock title={uiText('operational.wireRequest')} value={contract.wire} />
            <PreviewBlock title={uiText('operational.normalizedResponse')} value={contract.normalization} />
            <PreviewBlock title={uiText('operational.effectMapping')} value={operation.materialization} />
            <PreviewBlock
              title={uiText('operational.executionLimits')}
              value={{
                ...Object(operation.executionLimits),
                completionProbabilityThreshold: operation.completionProbabilityThreshold,
              }}
            />
          </>
        ) : (
          <p>
            {uiText(operation.contractReason === 'generative_operation_has_no_system1_contract' ? 'operational.generativeNoContract' : 'operational.noRequest')}
          </p>
        )}
        {operation.status !== 'compatible' ? (
          <p
            role="alert"
            style={{
              margin: 0,
              color: 'var(--lk-danger-fg, #c53030)',
              overflowWrap: 'anywhere',
            }}
          >
            <strong>{operation.operation}</strong> ({operation.source ?? 'unknown source'}):{' '}
            {operation.diagnostics.map(({ message }) => message).join('; ') || operation.status}
          </p>
        ) : null}
      </Grid>
    </details>
  );
}

function PreviewBlock({ title, value }: { title: string; value: unknown }) {
  return (
    <section aria-label={title} style={{ minWidth: 0 }}>
      <strong>{title}</strong>
      <pre
        style={{
          margin: '4px 0 0',
          maxHeight: 220,
          overflow: 'auto',
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
        }}
      >
        {safePreview(value)}
      </pre>
    </section>
  );
}
