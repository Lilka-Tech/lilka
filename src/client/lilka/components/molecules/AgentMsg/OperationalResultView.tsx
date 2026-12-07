import { t as uiText } from '@/client/lilka/i18n';
import { Text } from '@/client/lilka/components/ui/text';
import { type OperationalOutcomeV2, type OperationalResult, OperationalResultSchema, type OperationalResultV2 } from '@/server/shared/types/operational-result';

export function parseOperationalResult(text: string): OperationalResult | null {
  if (text.length > 1_000_000 || !text.trimStart().startsWith('{')) return null;
  try {
    const result = OperationalResultSchema.safeParse(JSON.parse(text));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
const valueText = (value: unknown): string => (typeof value === 'string' ? value : (JSON.stringify(value, null, 2) ?? ''));

type LegacyOutcome = Extract<OperationalResult, { version?: 1 }>['outcomes'][number];

function LegacyOutcomeView({ outcome }: { outcome: LegacyOutcome }) {
  if (outcome.kind === 'conclusion')
    return (
      <p style={{ margin: 0 }}>
        <strong>{uiText(`processing.${outcome.status}`)}</strong>
        {outcome.reason ? `: ${outcome.reason}` : ''}
      </p>
    );
  if (outcome.kind === 'decision')
    return (
      <div style={{ display: 'grid', gap: 6 }}>
        <strong>
          {outcome.evaluation}:{' '}
          {outcome.candidates.find((candidate) => candidate.id === outcome.selectedCandidateId)?.description ?? outcome.selectedCandidateId}
        </strong>
        <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{outcome.criteria}</p>
        <DecisionMeasures outcome={outcome} />
        <details>
          <summary>{uiText('processing.candidates')}</summary>
          <ul>
            {outcome.candidates.map((candidate) => (
              <li key={candidate.id}>
                {candidate.id}: {candidate.description}
                {outcome.measures.probability?.alternatives?.[candidate.id] !== undefined
                  ? ` · ${outcome.measures.probability.alternatives[candidate.id]}`
                  : ''}
              </li>
            ))}
          </ul>
        </details>
      </div>
    );
  if (outcome.kind === 'action_proposal')
    return (
      <p>
        {uiText('processing.proposed')}: <strong>{outcome.operation}</strong> · {uiText('processing.pendingAuthorization')}
      </p>
    );
  if (outcome.kind === 'tool_call')
    return (
      <p>
        {uiText('processing.authorizedTool')}: <strong>{outcome.toolName}</strong> · {outcome.authorizationId}
      </p>
    );
  if (outcome.kind === 'delegation')
    return (
      <p>
        {uiText('processing.delegations')}: <strong>{outcome.recipientAgentId}</strong> · {outcome.control}
      </p>
    );
  return (
    <details>
      <summary>{uiText('processing.observation')}</summary>
      <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{valueText(outcome.interpretation)}</pre>
    </details>
  );
}

function DecisionMeasures({ outcome }: { outcome: Extract<LegacyOutcome, { kind: 'decision' }> }) {
  return (
    <dl style={{ margin: 0 }}>
      {outcome.measures.probability ? (
        <>
          <dt>{uiText('processing.exclusiveProbability')}</dt>
          <dd>{outcome.measures.probability.value}</dd>
        </>
      ) : null}
      {outcome.measures.confidence ? (
        <>
          <dt>{uiText('processing.confidence')}</dt>
          <dd>{outcome.measures.confidence.value}</dd>
        </>
      ) : null}
      {outcome.measures.score ? (
        <>
          <dt>Score · {outcome.measures.score.meaning}</dt>
          <dd>
            {outcome.measures.score.value}
            {outcome.measures.score.scale ? ` (${outcome.measures.score.scale.minimum}–${outcome.measures.score.scale.maximum})` : ''}
          </dd>
        </>
      ) : null}
    </dl>
  );
}

export function OperationalResultView({ result }: { result: OperationalResult }) {
  if (result.version === 2) return <OperationalResultV2View result={result} />;
  const evidence = [
    ...new Map(result.outcomes.flatMap((outcome) => ('evidence' in outcome ? outcome.evidence : [])).map((item) => [JSON.stringify(item), item])).values(),
  ];
  return (
    <section aria-label={uiText('processing.decisionResult')} style={{ display: 'grid', gap: 12, fontSize: 13 }}>
      <header>
        <strong>{uiText('processing.decisionResult')}</strong>
        <Text as="div" size={12} tone="muted">
          {result.engine.provider}
          {result.engine.model ? ` · ${result.engine.model}` : ''} · {result.durationMs} ms
        </Text>
      </header>
      {result.outcomes.map((outcome) => (
        <LegacyOutcomeView key={outcome.id} outcome={outcome} />
      ))}
      {evidence.length ? (
        <details>
          <summary>{uiText('processing.evidence')}</summary>
          {evidence.map((item) => (
            <blockquote key={JSON.stringify(item)} style={{ margin: '8px 0', whiteSpace: 'pre-wrap' }}>
              {item.excerpt}
              <footer>{item.messageId ?? item.sourceId}</footer>
            </blockquote>
          ))}
        </details>
      ) : null}
      <details>
        <summary>{uiText('processing.inspectResult')}</summary>
        <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(result, null, 2)}</pre>
      </details>
    </section>
  );
}

function decisionValue(outcome: Extract<OperationalOutcomeV2, { kind: 'decision' }>): string {
  if (outcome.answer.kind === 'choice') return outcome.answer.selectedId;
  if (outcome.answer.kind === 'score') return `${outcome.answer.expected}`;
  return `${outcome.answer.probabilityTrue}`;
}

function TypedDecisionView({ outcome }: { outcome: Extract<OperationalOutcomeV2, { kind: 'decision' }> }) {
  const confidence = 'confidence' in outcome.answer ? outcome.answer.confidence : undefined;
  const distribution = outcome.answer.kind === 'noul' ? null : Object.entries(outcome.answer.probabilities).map(([id, probability]) => `${id}: ${probability}`);
  return (
    <section aria-label={`${outcome.questionKind} decision`}>
      <strong>
        {outcome.questionKind}: {decisionValue(outcome)}
      </strong>
      <dl style={{ margin: '4px 0 0' }}>
        <dt>{uiText('operational.disposition')}</dt>
        <dd>{outcome.disposition}</dd>
        <dt>{uiText('operational.authorityThreshold')}</dt>
        <dd>{outcome.threshold}</dd>
        {confidence !== undefined ? (
          <>
            <dt>{uiText('processing.confidence')}</dt>
            <dd>{confidence}</dd>
          </>
        ) : null}
        {outcome.answer.kind === 'noul' ? (
          <>
            <dt>{uiText('operational.probabilityTrue')}</dt>
            <dd>{outcome.answer.probabilityTrue}</dd>
          </>
        ) : null}
        {outcome.answer.kind === 'score' ? (
          <>
            <dt>{uiText('operational.orderedScale')}</dt>
            <dd>{outcome.answer.legend.map((level) => `${level.label}: ${level.value}`).join(' · ')}</dd>
          </>
        ) : null}
        {distribution ? (
          <>
            <dt>{uiText('operational.distribution')}</dt>
            <dd>{distribution.join(' · ')}</dd>
          </>
        ) : null}
      </dl>
    </section>
  );
}

function CompletionView({
  outcome,
  latestOperation,
  hasCollection,
}: {
  outcome: Extract<OperationalOutcomeV2, { kind: 'conclusion' }>;
  latestOperation?: Extract<OperationalOutcomeV2, { kind: 'action_proposal' }>;
  hasCollection: boolean;
}) {
  const noAuthorizedCapabilities = outcome.stopReason === 'no_authorized_capabilities';
  const operation = outcome.failedOperation?.operation ?? latestOperation?.operation ?? 'loop';
  const capability = outcome.failedOperation?.capability?.id;
  return (
    <section role={outcome.status === 'completed' ? 'status' : 'alert'}>
      <strong>
        {outcome.status}: {outcome.stopReason}
      </strong>
      <p style={{ margin: '4px 0' }}>
        {uiText('operational.operationLabel')} {operation}
        <OptionalDetail value={capability} />
      </p>
      {noAuthorizedCapabilities ? <p style={{ margin: '4px 0' }}>{uiText('operational.noAuthorizedCapabilities')}</p> : null}
      <PartialResult value={outcome.partialResult} />
      <FinalResult value={outcome.result} hidden={hasCollection} />
      <p style={{ margin: 0 }}>
        {uiText('operational.recoveryLabel')} {outcome.recoverableAction.kind}
        <OptionalDetail value={outcome.recoverableAction.detail} />
      </p>
    </section>
  );
}

function OptionalDetail({ value }: { value?: string }) {
  return value ? <> · {value}</> : null;
}

function PartialResult({ value }: { value: unknown }) {
  if (emptyResult(value)) return null;
  return (
    <>
      <span>{uiText('operational.partialResult')}</span>
      <pre>{valueText(value)}</pre>
    </>
  );
}

function FinalResult({ value, hidden }: { value: unknown; hidden: boolean }) {
  if (emptyResult(value) || hidden) return null;
  return <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{valueText(value)}</pre>;
}

function emptyResult(value: unknown): boolean {
  return value === undefined || (Array.isArray(value) && value.length === 0);
}

function OperationalOutcomeV2View({
  outcome,
  latestOperation,
  hasCollection,
}: {
  outcome: OperationalOutcomeV2;
  latestOperation?: Extract<OperationalOutcomeV2, { kind: 'action_proposal' }>;
  hasCollection: boolean;
}) {
  if (outcome.kind === 'decision' || outcome.kind === 'action_proposal' || outcome.kind === 'tool_call') return <DecisionActionOutcome outcome={outcome} />;
  return <ObservedOutcome outcome={outcome} latestOperation={latestOperation} hasCollection={hasCollection} />;
}

function DecisionActionOutcome({ outcome }: { outcome: Extract<OperationalOutcomeV2, { kind: 'decision' | 'action_proposal' | 'tool_call' }> }) {
  if (outcome.kind === 'decision') return <TypedDecisionView outcome={outcome} />;
  if (outcome.kind === 'action_proposal')
    return (
      <section aria-label={uiText('operational.actionProposal')}>
        <strong>
          {uiText('processing.proposed')}: {outcome.operation}
        </strong>
        <p style={{ margin: '4px 0' }}>
          {outcome.capability.kind}:{outcome.capability.id} · {outcome.effect}
        </p>
        <ArgumentProvenance arguments={outcome.arguments} />
      </section>
    );
  return (
    <p>
      <strong>{uiText('processing.authorizedTool')}:</strong> {outcome.capabilityId}
    </p>
  );
}

function ObservedOutcome({
  outcome,
  latestOperation,
  hasCollection,
}: {
  outcome: Extract<OperationalOutcomeV2, { kind: 'observation' | 'input_request' | 'collection' | 'conclusion' }>;
  latestOperation?: Extract<OperationalOutcomeV2, { kind: 'action_proposal' }>;
  hasCollection: boolean;
}) {
  if (outcome.kind === 'observation')
    return (
      <details>
        <summary>
          {uiText('processing.observation')}: {outcome.capability.id}
        </summary>
        <ArgumentProvenance arguments={outcome.arguments} />
        {outcome.error ? (
          <p role="alert">
            {outcome.error.code}: {outcome.error.message} · {outcome.error.recoverable ? 'recoverable' : 'terminal'}
          </p>
        ) : null}
        {outcome.result !== undefined ? <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{valueText(outcome.result)}</pre> : null}
      </details>
    );
  if (outcome.kind === 'input_request')
    return (
      <p>
        <strong>{uiText('operational.inputRequiredLabel')}</strong> {outcome.fields.join(', ')} {uiText('operational.checkpoint')} {outcome.checkpointVersion}
      </p>
    );
  if (outcome.kind === 'collection') return <OperationalCollection outcome={outcome} />;
  return <CompletionView outcome={outcome} latestOperation={latestOperation} hasCollection={hasCollection} />;
}

function inspectableResult(result: OperationalResultV2): OperationalResultV2 {
  return {
    ...result,
    outcomes: result.outcomes.map((outcome) => {
      if (outcome.kind !== 'collection' || outcome.presentation.kind === 'raw') return outcome;
      const fields = outcome.presentation.kind === 'table' ? outcome.presentation.columns.map((column) => column.key) : outcome.presentation.fields;
      return {
        ...outcome,
        rows: outcome.rows?.map((row) => Object.fromEntries(fields.map((field) => [field, row[field]]))),
      };
    }),
  };
}

function OperationalResultV2View({ result }: { result: OperationalResultV2 }) {
  const latestOperation = [...result.outcomes].reverse().find((outcome) => outcome.kind === 'action_proposal') as
    | Extract<OperationalOutcomeV2, { kind: 'action_proposal' }>
    | undefined;
  const hasCollection = result.outcomes.some((outcome) => outcome.kind === 'collection');
  return (
    <section aria-label={uiText('processing.decisionResult')} style={{ display: 'grid', gap: 12, fontSize: 13 }}>
      <header>
        <strong>{uiText('processing.decisionResult')}</strong>
        <Text as="div" size={12} tone="muted">
          {result.engine.provider === 'not_invoked' ? uiText('operational.engineNotInvoked') : result.engine.provider}
          {result.engine.model ? ` · ${result.engine.model}` : ''} · {result.durationMs} ms
        </Text>
      </header>
      {result.outcomes.map((outcome) => (
        <OperationalOutcomeV2View key={outcome.id} outcome={outcome} latestOperation={latestOperation} hasCollection={hasCollection} />
      ))}
      <details>
        <summary>{uiText('processing.inspectResult')}</summary>
        <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(inspectableResult(result), null, 2)}</pre>
      </details>
    </section>
  );
}

function ArgumentProvenance({ arguments: values }: { arguments: Record<string, { value: unknown; source: string; sourceId: string }> }) {
  return (
    <dl style={{ margin: 0 }}>
      {Object.entries(values).map(([name, argument]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>
            {valueText(argument.value)} · {argument.source} ({argument.sourceId})
          </dd>
        </div>
      ))}
    </dl>
  );
}

function OperationalCollection({ outcome }: { outcome: Extract<OperationalOutcomeV2, { kind: 'collection' }> }) {
  if (outcome.presentation.kind === 'raw')
    return (
      <details>
        <summary>{uiText('operational.rawCollection')}</summary>
        <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{valueText(outcome.raw)}</pre>
      </details>
    );
  const fields = outcome.presentation.kind === 'table' ? outcome.presentation.columns.map((column) => column.key) : outcome.presentation.fields;
  const labels = outcome.presentation.kind === 'table' ? Object.fromEntries(outcome.presentation.columns.map((column) => [column.key, column.label])) : {};
  if (outcome.presentation.kind === 'table')
    return (
      <div style={{ maxWidth: '100%', overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              {fields.map((field) => (
                <th key={field}>{labels[field] ?? field}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {outcome.rows?.map((row) => (
              <tr key={`${outcome.id}:${JSON.stringify(row)}`}>
                {fields.map((field) => (
                  <td key={field}>{valueText(row[field])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  return (
    <ul>
      {outcome.rows?.map((row) => (
        <li key={`${outcome.id}:${JSON.stringify(row)}`}>
          {fields.map((field) => (
            <span key={field}>
              <strong>{field}:</strong> {valueText(row[field])}{' '}
            </span>
          ))}
        </li>
      ))}
    </ul>
  );
}
