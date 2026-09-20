import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { useStreamEventHandler } from '@/client/lilka/hooks/useStreamEventHandler';
import type { SubagentStreamEvent } from '@/client/lilka/utils/stream';

type Handler = ReturnType<typeof useStreamEventHandler>;

/**
 * Exercises useStreamEventHandler.handleSubagentEvent — the live reducer that
 * populates subagentsMap during a generation. We render the hook via the
 * happy-dom harness (matching the repo's other hook tests) and assert on the
 * exposed stateRef, which mirrors the shape the UI consumes.
 */
async function withHandler(run: (handler: Handler) => Promise<void> | void) {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { useStreamEventHandler } = await import('@/client/lilka/hooks/useStreamEventHandler');
  let handler: Handler | undefined;
  function Host() {
    handler = useStreamEventHandler({ onUpdate: () => {} });
    return null;
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Host />));
    await run(handler!);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
}

const startEvent: SubagentStreamEvent = { type: 'subagent-start', subagentId: 's1', depth: 1, role: 'Researcher' };

it('moves a dialogue entry from pending to answered with the right answer', async () => {
  await withHandler((handler) => {
    handler.handleSubagentEvent(startEvent);
    handler.handleSubagentEvent({ type: 'subagent-question', subagentId: 's1', depth: 1, questionId: 'q1', question: 'Which file?', context: 'src/index.ts' });

    const pending = handler.stateRef.current.subagentsMap.get('s1');
    expect(pending?.dialogue).toHaveLength(1);
    expect(pending?.dialogue?.[0]).toMatchObject({ questionId: 'q1', question: 'Which file?', context: 'src/index.ts', status: 'pending' });
    expect(pending?.dialogue?.[0].answer).toBeUndefined();

    handler.handleSubagentEvent({ type: 'subagent-answer', subagentId: 's1', depth: 1, questionId: 'q1', answer: 'Use src/main.ts' });

    const answered = handler.stateRef.current.subagentsMap.get('s1');
    expect(answered?.dialogue).toHaveLength(1);
    expect(answered?.dialogue?.[0]).toMatchObject({ questionId: 'q1', status: 'answered', answer: 'Use src/main.ts' });
  });
});

it('records tool calls and does not double-add ask_parent as a plain tool call', async () => {
  await withHandler((handler) => {
    handler.handleSubagentEvent(startEvent);
    handler.handleSubagentEvent({ type: 'subagent-tool-call', subagentId: 's1', depth: 1, toolName: 'search', args: { q: 'lilka' } });
    handler.handleSubagentEvent({ type: 'subagent-tool-call', subagentId: 's1', depth: 1, toolName: 'ask_parent', args: { question: 'hidden?' } });

    const state = handler.stateRef.current.subagentsMap.get('s1');
    expect(state?.toolCalls).toHaveLength(1);
    expect(state?.toolCalls?.[0]).toMatchObject({ toolName: 'search', status: 'done' });
    expect(state?.toolCalls?.some((call) => call.toolName === 'ask_parent')).toBe(false);
  });
});
