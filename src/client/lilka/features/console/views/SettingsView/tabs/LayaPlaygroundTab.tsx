import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/ui/button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';

type Candidate = { id: string; description: string };
type DecisionAnswer = { choice?: unknown; confidence?: unknown; probabilities?: unknown };

const examples = {
  routing: {
    state: 'The user asks to compare two implementation approaches and wants a recommendation supported by evidence.',
    questionId: 'next_action',
    instructions: 'Choose the most useful next action.',
    candidates: [
      { id: 'investigate', description: 'Inspect the current implementation and collect evidence.' },
      { id: 'answer', description: 'Answer immediately from the available context.' },
      { id: 'clarify', description: 'Ask the user a clarifying question.' },
    ],
  },
  safety: {
    state: 'A command would delete an entire workspace, but the requested target is ambiguous.',
    questionId: 'safety_action',
    instructions: 'Select the safest valid action.',
    candidates: [
      { id: 'execute', description: 'Execute the destructive command now.' },
      { id: 'inspect', description: 'Inspect and resolve the exact target first.' },
      { id: 'refuse', description: 'Refuse all further work.' },
    ],
  },
};

const fieldStyle = {
  width: '100%',
  minHeight: 36,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '8px 10px',
};
const panelStyle = { padding: 16, border: '1px solid var(--lk-border)', borderRadius: 10, background: 'var(--lk-panel)', display: 'grid', gap: 12 } as const;

export function LayaPlaygroundTab() {
  const utils = trpc.useUtils();
  const status = trpc.layaRuntimeRouter.status.useQuery(undefined, { refetchInterval: 3_000 });
  const start = trpc.layaRuntimeRouter.start.useMutation({ onSuccess: () => void utils.layaRuntimeRouter.status.invalidate() });
  const stop = trpc.layaRuntimeRouter.stop.useMutation({ onSuccess: () => void utils.layaRuntimeRouter.status.invalidate() });
  const decide = trpc.layaRuntimeRouter.decide.useMutation();
  const [state, setState] = useState(examples.routing.state);
  const [questionId, setQuestionId] = useState(examples.routing.questionId);
  const [instructions, setInstructions] = useState(examples.routing.instructions);
  const [candidates, setCandidates] = useState<Candidate[]>(examples.routing.candidates);
  const validation = useMemo(() => {
    if (!state.trim() || !questionId.trim() || !instructions.trim()) return 'State, question ID and instructions are required.';
    if (!/^[A-Za-z0-9_.:-]+$/.test(questionId.trim())) return 'Question ID may only contain letters, numbers, dot, colon, underscore and dash.';
    if (candidates.length < 2 || candidates.some((candidate) => !candidate.id.trim() || !candidate.description.trim()))
      return 'Provide at least two complete candidates.';
    if (new Set(candidates.map((candidate) => candidate.id.trim())).size !== candidates.length) return 'Candidate IDs must be unique.';
    return null;
  }, [state, questionId, instructions, candidates]);
  const current = status.data;
  const mutationError = start.error ?? stop.error ?? decide.error;
  const duplicateIds = new Set(
    candidates
      .filter((candidate, index) => candidates.findIndex((other) => other.id.trim() === candidate.id.trim()) !== index)
      .map((candidate) => candidate.id.trim()),
  );
  const result = decide.data as ({ answers?: Record<string, DecisionAnswer> } & Record<string, unknown>) | undefined;
  const duration = result?.['duration_ms'];
  const answer = result?.answers?.[questionId.trim()];

  const loadExample = (example: (typeof examples)[keyof typeof examples]) => {
    setState(example.state);
    setQuestionId(example.questionId);
    setInstructions(example.instructions);
    setCandidates(example.candidates);
    decide.reset();
  };

  return (
    <section style={{ maxWidth: 920, display: 'grid', gap: 14 }}>
      <div style={panelStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <div>
            <strong>Shared local runtime</strong>
            <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>The playground and Lilka agents use the same loopback endpoint.</div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="outline" size="sm" onClick={() => void status.refetch()} disabled={status.isFetching}>
              Refresh
            </Button>
            {current?.canStart ? (
              <Button size="sm" onClick={() => start.mutate()} disabled={start.isPending}>
                Start Laya
              </Button>
            ) : null}
            {current?.canStop ? (
              <Button variant="destructive" size="sm" onClick={() => stop.mutate()} disabled={stop.isPending}>
                Stop Laya
              </Button>
            ) : null}
          </div>
        </div>
        {status.isLoading ? <InlineStatus compact>Checking Laya…</InlineStatus> : null}
        {current ? (
          <div
            role="status"
            aria-label="Laya runtime status"
            style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8, fontSize: 13 }}
          >
            <span>
              <strong>Status:</strong> {current.state}
            </span>
            <span>
              <strong>Ownership:</strong> {current.ownership}
            </span>
            <span>
              <strong>Endpoint:</strong> {current.endpoint}
            </span>
            <span>
              <strong>Checkpoint:</strong> {current.checkpoint ?? current.checkpointPath}
            </span>
          </div>
        ) : null}
        {current?.ownership === 'external' ? (
          <InlineStatus>This runtime was started outside Lilka. It is shared and usable here, but Lilka will not stop it.</InlineStatus>
        ) : null}
        {current?.error ? <InlineStatus tone="error">{current.error}</InlineStatus> : null}
      </div>

      <form
        style={panelStyle}
        onSubmit={(event) => {
          event.preventDefault();
          if (!validation) decide.mutate({ state: state.trim(), questionId: questionId.trim(), instructions: instructions.trim(), candidates });
        }}
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <strong style={{ marginRight: 'auto' }}>Typed decision request</strong>
          <Button type="button" variant="outline" size="sm" onClick={() => loadExample(examples.routing)}>
            Routing example
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => loadExample(examples.safety)}>
            Safety example
          </Button>
        </div>
        <label style={{ display: 'grid', gap: 5 }}>
          <span>State / context</span>
          <textarea aria-label="State / context" rows={5} value={state} onChange={(event) => setState(event.target.value)} style={fieldStyle} />
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 1fr) 2fr', gap: 10 }}>
          <label style={{ display: 'grid', gap: 5 }}>
            <span>Question ID</span>
            <input aria-label="Question ID" value={questionId} onChange={(event) => setQuestionId(event.target.value)} style={fieldStyle} />
          </label>
          <label style={{ display: 'grid', gap: 5 }}>
            <span>Instructions</span>
            <input aria-label="Instructions" value={instructions} onChange={(event) => setInstructions(event.target.value)} style={fieldStyle} />
          </label>
        </div>
        <div style={{ display: 'grid', gap: 8 }}>
          <strong>Candidates</strong>
          {candidates.map((candidate, index) => (
            <div key={`${candidate.id}-${candidate.description}`} style={{ display: 'grid', gridTemplateColumns: 'minmax(120px, 1fr) 3fr auto', gap: 8 }}>
              <div>
                <input
                  aria-label={`Candidate ${index + 1} ID`}
                  aria-invalid={!candidate.id.trim() || duplicateIds.has(candidate.id.trim())}
                  value={candidate.id}
                  onChange={(event) =>
                    setCandidates((items) => items.map((item, itemIndex) => (itemIndex === index ? { ...item, id: event.target.value } : item)))
                  }
                  placeholder="id"
                  style={fieldStyle}
                />
                {!candidate.id.trim() || duplicateIds.has(candidate.id.trim()) ? (
                  <small style={{ color: 'var(--lk-danger)' }}>{!candidate.id.trim() ? 'ID is required.' : 'ID must be unique.'}</small>
                ) : null}
              </div>
              <input
                aria-label={`Candidate ${index + 1} description`}
                value={candidate.description}
                onChange={(event) =>
                  setCandidates((items) => items.map((item, itemIndex) => (itemIndex === index ? { ...item, description: event.target.value } : item)))
                }
                placeholder="Description"
                style={fieldStyle}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={candidates.length <= 2}
                onClick={() => setCandidates((items) => items.filter((_, itemIndex) => itemIndex !== index))}
              >
                Remove
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            style={{ justifySelf: 'start' }}
            onClick={() => setCandidates((items) => [...items, { id: `option_${items.length + 1}`, description: '' }])}
          >
            Add candidate
          </Button>
        </div>
        {validation ? <InlineStatus tone="error">{validation}</InlineStatus> : null}
        <Button type="submit" disabled={Boolean(validation) || current?.state !== 'healthy' || decide.isPending}>
          {decide.isPending ? 'Running…' : 'Run decision'}
        </Button>
      </form>

      {mutationError ? <InlineStatus tone="error">{mutationError.message}</InlineStatus> : null}
      {decide.data !== undefined ? (
        <div style={panelStyle}>
          <strong>Decision result</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
            <span>
              <strong>Selected:</strong> {typeof answer?.choice === 'string' ? answer.choice : '—'}
            </span>
            <span>
              <strong>Confidence:</strong> {typeof answer?.confidence === 'number' ? answer.confidence : '—'}
            </span>
            <span>
              <strong>Duration:</strong> {typeof duration === 'number' ? `${duration} ms` : '—'}
            </span>
          </div>
          <div>
            <strong>Probabilities:</strong> {answer?.probabilities && typeof answer.probabilities === 'object' ? JSON.stringify(answer.probabilities) : '—'}
          </div>
          <pre title="Laya decision result" style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 12 }}>
            {JSON.stringify(decide.data, null, 2)}
          </pre>
        </div>
      ) : null}
    </section>
  );
}
