type RuntimeOperationPreviewInput = {
  operation: string;
  engine: { kind: 'model' | 'decision' | 'acp'; ref: string; name: string } | null;
  questionKind: 'choice' | 'score' | 'noul' | null;
  source: 'agent' | 'project_default' | 'project_restriction' | null;
  status: 'compatible' | 'unavailable' | 'incompatible' | 'unconfigured';
  diagnostics: Array<{ code: string; message: string }>;
};

const MAX_PREVIEW_CHARACTERS = 8_000;

function questionContract(operation: RuntimeOperationPreviewInput) {
  const id = `${operation.operation}:preview`;
  if (operation.questionKind === 'choice')
    return {
      providerNeutral: { id, kind: 'choice', instruction: `Select an authorized candidate for ${operation.operation}`, options: '<runtime candidates>' },
      wire: { type: 'choice', instructions: `Select an authorized candidate for ${operation.operation}`, criteria: '<candidate id -> criterion>' },
      normalized: { questionId: id, kind: 'choice', selectedId: '<candidate id>', probabilities: '<candidate id -> 0..1>', confidence: '<optional 0..1>' },
    };
  if (operation.questionKind === 'score')
    return {
      providerNeutral: { id, kind: 'score', instruction: `Rank relevance for ${operation.operation}`, levels: '<ordered id, label, value>' },
      wire: { type: 'score', instructions: `Rank relevance for ${operation.operation}`, criteria: '<ordered level labels>' },
      normalized: { questionId: id, kind: 'score', expected: '<number>', legend: '<ordered id, label, value>', probabilities: '<level -> 0..1>', confidence: '<optional 0..1>' },
    };
  if (operation.questionKind === 'noul')
    return {
      providerNeutral: { id, kind: 'noul', proposition: `The ${operation.operation} condition is satisfied`, criteria: { false: 'condition not met', true: 'condition met' } },
      wire: { type: 'noul', instructions: `The ${operation.operation} condition is satisfied`, criteria: { false: 'condition not met', true: 'condition met' } },
      normalized: { questionId: id, kind: 'noul', probabilityTrue: '<0..1>', confidence: '<optional 0..1>' },
    };
  return { providerNeutral: null, wire: null, normalized: null };
}

function safePreview(value: unknown): string {
  const redacted = JSON.stringify(
    value,
    (key, item) => (/api[-_]?key|authorization|secret|token|password/i.test(key) ? '<redacted>' : item),
    2,
  );
  if (!redacted) return '';
  return redacted.length <= MAX_PREVIEW_CHARACTERS ? redacted : `${redacted.slice(0, MAX_PREVIEW_CHARACTERS)}\n<truncated>`;
}

export function AgentRuntimeOperationPreview({ operation }: { operation: RuntimeOperationPreviewInput }) {
  const contract = questionContract(operation);
  const materialization = {
    selected: operation.questionKind === 'choice' ? 'normalized.selectedId' : 'qualified decision',
    proposal: 'authorized runtime capability proposal',
    arguments: 'validated values with source provenance',
    guard: 'live identity, schema, permission, confirmation and duplicate-effect checks',
    effect: `${operation.operation} through the existing executor`,
  };
  return (
    <details style={{ gridColumn: '1 / -1', minWidth: 0 }}>
      <summary>Inspect redacted contract</summary>
      <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
        <PreviewBlock title="Provider-neutral request" value={contract.providerNeutral} />
        <PreviewBlock
          title="Provider wire request"
          value={{ model: operation.engine ? '<configured external model id>' : null, state: '<bounded runtime snapshot>', questions: contract.wire }}
        />
        <PreviewBlock title="Normalized response" value={contract.normalized} />
        <PreviewBlock title="Effect mapping" value={materialization} />
        {operation.status !== 'compatible' ? (
          <p role="alert" style={{ margin: 0, color: 'var(--lk-danger-fg, #c53030)', overflowWrap: 'anywhere' }}>
            <strong>{operation.operation}</strong> ({operation.source ?? 'unknown source'}):{' '}
            {operation.diagnostics.map((diagnostic) => diagnostic.message).join('; ') || operation.status}
          </p>
        ) : null}
      </div>
    </details>
  );
}

function PreviewBlock({ title, value }: { title: string; value: unknown }) {
  return (
    <section aria-label={title} style={{ minWidth: 0 }}>
      <strong>{title}</strong>
      <pre style={{ margin: '4px 0 0', maxHeight: 220, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{safePreview(value)}</pre>
    </section>
  );
}
