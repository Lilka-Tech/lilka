import { expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { OperationalResultView, parseOperationalResult } from '@/client/lilka/components/molecules/AgentMsg/OperationalResultView';
import type { OperationalResult } from '@/server/shared/types/operational-result';

const result: OperationalResult = {
  version: 1,
  engine: { kind: 'decision', provider: 'jev', model: 'configured-selector' },
  durationMs: 45,
  outcomes: [
    {
      kind: 'decision',
      id: 'decision-1',
      evaluation: 'Next operation',
      selectedCandidateId: 'none',
      candidates: [
        { id: 'none', description: 'No action required' },
        { id: 'write', description: 'Propose memory' },
      ],
      criteria: 'No durable information in this greeting.',
      measures: {
        probability: { value: 0.8, meaning: 'exclusive_candidate_probability', alternatives: { none: 0.8, write: 0.2 } },
        confidence: { value: 0.6, meaning: 'engine_reported_confidence' },
        score: { value: 7, meaning: 'retrieval relevance', scale: { minimum: 0, maximum: 10 } },
      },
      evidence: [{ sourceId: 'conversation', messageId: 'message-1', excerpt: 'Hello' }],
    },
    { kind: 'conclusion', id: 'done', status: 'completed', result: { action: 'none' } },
  ],
};

it('renders a purely decisive conclusion with distinct probability, confidence, score and source evidence (ACP-03)', () => {
  const parsed = parseOperationalResult(JSON.stringify(result));
  expect(parsed).toEqual(result);
  const html = renderToStaticMarkup(<OperationalResultView result={parsed!} />);
  expect(html).toContain('Decision result');
  expect(html).toContain('No action required');
  expect(html).toContain('No durable information in this greeting.');
  expect(html).toContain('Probability among exclusive candidates');
  expect(html).toContain('Confidence');
  expect(html).toContain('retrieval relevance');
  expect(html).toContain('configured-selector');
  expect(html).toContain('message-1');
  expect(html).toContain('Hello');
});

it('does not interpret arbitrary or malformed model JSON as an operational result (ACP-03/10)', () => {
  expect(parseOperationalResult('{"version":1,"engine":{"kind":"decision"},"outcomes":[{"kind":"decision"}]}')).toBeNull();
  expect(parseOperationalResult('Normal answer.')).toBeNull();
  expect(parseOperationalResult(JSON.stringify({ ...result, outcomes: [{ kind: 'execute', command: 'invented' }] }))).toBeNull();
});
