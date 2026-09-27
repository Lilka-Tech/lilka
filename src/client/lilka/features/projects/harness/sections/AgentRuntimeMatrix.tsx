import { AgentRuntimeOperationPreview } from '@/client/lilka/features/projects/components/AgentRuntimeOperationPreview';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './HarnessBehaviors.module.css';

type RuntimeOperation = {
  operation: string;
  controller: 'closed' | 'generative';
  engine: {
    kind: 'model' | 'decision' | 'acp';
    ref: string;
    name: string;
    capabilities: string[];
  } | null;
  questionKind: 'choice' | 'score' | 'noul' | null;
  fallbackOn: string[];
  onUnsupported: 'error' | 'skip' | null;
  source: 'agent' | 'project_default' | 'project_restriction' | null;
  capabilityScope: {
    denyAll?: boolean;
    allowed: string[];
    denied: string[];
    dynamicCatalog: true;
  };
  argumentCoverage: {
    status: 'dynamic' | 'not_applicable';
    sources: string[];
    capabilities?: unknown[];
  };
  contract?: unknown;
  contractReason?: string;
  materialization?: unknown[];
  executionLimits?: unknown;
  completionProbabilityThreshold?: number;
  limits: {
    timeoutMs: number | null;
    maxRetries: number | null;
    minConfidence: number | null;
  };
  status: 'compatible' | 'unavailable' | 'incompatible' | 'unconfigured';
  diagnostics: Array<{ code: string; message: string }>;
};

type DecisionGraphInspection = {
  version: number;
  revision: number;
  questions: Array<{ id: string; kind: 'choice' | 'noul' | 'score'; prompt: string; enabled: boolean; order: number }>;
  routes: Array<{ id: string; from: string; port: string; to: string; priority: number; enabled: boolean }>;
  diagnostics: Array<{ code: string; message: string }>;
};

export function AgentRuntimeMatrix({
  operations,
  effectivePolicyHash,
  decisionGraph,
}: {
  operations: RuntimeOperation[];
  effectivePolicyHash: string;
  decisionGraph?: DecisionGraphInspection | null;
}) {
  return (
    <section className={styles.runtimeMatrix} aria-label={uiText('projects.behaviors.agentRuntime.summaryLabel')}>
      <header className={styles.runtimeMatrixHeader}>
        <strong>{uiText('projects.behaviors.agentRuntime.effectiveOperationsReadOnly')}</strong>
        <code title={effectivePolicyHash}>{effectivePolicyHash.slice(0, 12)}</code>
      </header>
      <table className={styles.runtimeMatrixTable} {...{ role: 'table' }} aria-label={uiText('projects.behaviors.agentRuntime.summaryLabel')}>
        <tbody>
          {operations.map((operation) => (
            <RuntimeOperationRow key={operation.operation} operation={operation} />
          ))}
        </tbody>
      </table>
      {decisionGraph && (
        <section aria-label={uiText('decisionFlow.effectiveGraph')}>
          <strong>{uiText('decisionFlow.graphSummary', { version: decisionGraph.version, revision: decisionGraph.revision })}</strong>
          <ol>
            {decisionGraph.questions.map((question) => (
              <li key={question.id}>
                {question.order}. {question.id} · {question.kind} · {question.prompt}
                {question.enabled ? '' : uiText('decisionFlow.disabledSuffix')}
              </li>
            ))}
          </ol>
          <ul>
            {decisionGraph.routes.map((route) => (
              <li key={route.id}>
                {route.id}: {route.from} / {route.port} → {route.to} {uiText('decisionFlow.prioritySuffix', { priority: route.priority })}
                {route.enabled ? '' : uiText('decisionFlow.disabledSuffix')}
              </li>
            ))}
          </ul>
          {decisionGraph.diagnostics.map((diagnostic) => (
            <p key={diagnostic.code + diagnostic.message} role="alert">
              {diagnostic.message}
            </p>
          ))}
        </section>
      )}
    </section>
  );
}

function capabilityScopeText(operation: RuntimeOperation): string {
  if (operation.capabilityScope.denyAll) return 'All capabilities denied';
  if (operation.capabilityScope.allowed.length) return `${operation.capabilityScope.allowed.length} allowed`;
  if (operation.capabilityScope.denied.length) return `${operation.capabilityScope.denied.length} denied`;
  return 'dynamic catalog';
}

function limitsText(operation: RuntimeOperation): string {
  return [
    operation.limits.timeoutMs === null ? null : `${operation.limits.timeoutMs} ms`,
    operation.limits.maxRetries === null ? null : `${operation.limits.maxRetries} retries`,
    operation.limits.minConfidence === null ? null : `min ${operation.limits.minConfidence}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

type CapabilityCoverage = {
  capability: { id: string };
  requiredFields: Array<{ name: string; status: string; source: string }>;
};

function ArgumentCoverage({ coverage }: { coverage: RuntimeOperation['argumentCoverage'] }) {
  if (coverage.status !== 'dynamic') return <>—</>;
  const capabilities = (coverage.capabilities ?? []) as CapabilityCoverage[];
  return (
    <>
      {capabilities.length} {uiText('components.capabilities.a4a9d4')} · {coverage.sources.join(', ') || 'no resolved arguments'}
      {capabilities.length ? (
        <details>
          <summary>{uiText('operational.argumentCoverage')}</summary>
          <ul>
            {capabilities.map((capability) => (
              <li key={capability.capability.id}>
                {capability.capability.id}:{' '}
                {capability.requiredFields.map((field) => `${field.name} — ${field.status} (${field.source})`).join('; ') || 'no required arguments'}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

function RuntimeOperationRow({ operation }: { operation: RuntimeOperation }) {
  return (
    /* biome-ignore lint/a11y/noRedundantRoles: explicit row role is required by the accessibility contract */
    <tr role="row">
      {/* biome-ignore lint/a11y/noRedundantRoles: explicit cell role is required by the accessibility contract */}
      <td role="cell">
        <div className={styles.runtimeMatrixRow} data-status={operation.status}>
          <div className={styles.runtimeOperationIdentity}>
            <strong>{operation.operation}</strong>
            <span>{operation.controller}</span>
          </div>
          <div className={styles.runtimeOperationEngine}>
            <span className={styles.runtimeOperationEngineName}>{operation.engine?.name ?? 'No engine'}</span>
            <span className={styles.runtimeOperationBadges}>
              {operation.engine ? <span>{operation.engine.kind}</span> : null}
              {operation.questionKind ? <span>{operation.questionKind}</span> : null}
              <span>{operation.status}</span>
            </span>
          </div>
          <RuntimeOperationDetails operation={operation} />
          {operation.diagnostics.map((diagnostic) => (
            <p className={styles.runtimeOperationDiagnostic} role="alert" key={`${operation.operation}:${diagnostic.code}`}>
              <strong>{operation.operation}</strong>: {diagnostic.message}
            </p>
          ))}
          <AgentRuntimeOperationPreview operation={operation} />
        </div>
      </td>
    </tr>
  );
}

function RuntimeOperationDetails({ operation }: { operation: RuntimeOperation }) {
  const limits = limitsText(operation);
  const choiceContract = operation.questionKind === 'choice' ? choiceContractSummary(operation.contract) : null;
  const stepLimit = (operation.executionLimits as { maxSteps?: unknown } | undefined)?.maxSteps;
  return (
    <dl className={styles.runtimeOperationDetails}>
      <div>
        <dt>{uiText('operational.fallback')}</dt>
        <dd>{operation.fallbackOn.join(', ') || operation.onUnsupported || '—'}</dd>
      </div>
      <div>
        <dt>{uiText('operational.source')}</dt>
        <dd>{operation.source ?? '—'}</dd>
      </div>
      <div>
        <dt>{uiText('operational.scope')}</dt>
        <dd>{capabilityScopeText(operation)}</dd>
      </div>
      <div>
        <dt>{uiText('operational.arguments')}</dt>
        <dd>
          <ArgumentCoverage coverage={operation.argumentCoverage} />
        </dd>
      </div>
      <div>
        <dt>{uiText('operational.limits')}</dt>
        <dd>
          {[
            limits,
            typeof stepLimit === 'number'
              ? uiText('projects.behaviors.agentRuntime.steps', {
                  count: stepLimit,
                })
              : '',
          ]
            .filter(Boolean)
            .join(' · ') || '—'}
        </dd>
      </div>
      {choiceContract ? <ChoiceContractDetails operation={operation} contract={choiceContract} /> : null}
    </dl>
  );
}

function ChoiceContractDetails({ operation, contract }: { operation: RuntimeOperation; contract: ReturnType<typeof choiceContractSummary> }) {
  const advisors = operation.capabilityScope.allowed.filter((name) => name.startsWith('advisor:'));
  return (
    <>
      <div>
        <dt>{uiText('projects.behaviors.agentRuntime.authorizedTools')}</dt>
        <dd>{operation.capabilityScope.allowed.join(', ') || uiText('projects.behaviors.agentRuntime.none')}</dd>
      </div>
      <div>
        <dt>{uiText('projects.behaviors.agentRuntime.directToolResult')}</dt>
        <dd>
          {contract.terminal.includes('send_tool_result')
            ? uiText('projects.behaviors.agentRuntime.available')
            : uiText('projects.behaviors.agentRuntime.unavailable')}
        </dd>
      </div>
      <div>
        <dt>{uiText('projects.behaviors.agentRuntime.delegationPath')}</dt>
        <dd>{advisors.join(', ') || uiText('projects.behaviors.agentRuntime.none')}</dd>
      </div>
      <div>
        <dt>{uiText('projects.behaviors.agentRuntime.defaultResponses')}</dt>
        <dd>{contract.defaults.join(', ') || uiText('projects.behaviors.agentRuntime.none')}</dd>
      </div>
    </>
  );
}

function choiceContractSummary(contract: unknown): {
  terminal: string[];
  defaults: string[];
} {
  const neutral = (
    contract as {
      providerNeutral?: { terminal?: unknown; defaults?: unknown };
    } | null
  )?.providerNeutral;
  return {
    terminal: Array.isArray(neutral?.terminal) ? neutral.terminal.filter((value): value is string => typeof value === 'string') : [],
    defaults: Array.isArray(neutral?.defaults)
      ? neutral.defaults.flatMap((value) => (value && typeof value === 'object' && 'label' in value && typeof value.label === 'string' ? [value.label] : []))
      : [],
  };
}
