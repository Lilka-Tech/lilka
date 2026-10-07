import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { t as uiText } from '@/client/lilka/i18n';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';

/**
 * Client-only flow validation surfaced in the engine builder: orphan answers
 * (a possible answer with no enabled destination) and unreachable steps (nodes
 * a BFS from the entry over enabled edges never reaches). No schema/runtime is
 * touched — these are visual warnings computed from the graph the editor holds.
 */
async function mount(graph: DecisionGraphV1, preview = true): Promise<{ root: HTMLDivElement; teardown: () => Promise<void> }> {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { DecisionGraphEditor } = await import('@/client/lilka/features/workshop/editors/agents/DecisionGraphEditor');
  const root = document.createElement('div');
  document.body.append(root);
  const reactRoot = createRoot(root);
  await act(async () => reactRoot.render(<DecisionGraphEditor graph={graph} onChange={() => undefined} preview={preview} />));
  return {
    root,
    teardown: async () => {
      await act(async () => reactRoot.unmount());
      root.remove();
      browser.happyDOM.abort();
    },
  };
}

it('reports the unused legacy presentation terminal while shipped answer routes remain complete', async () => {
  const { root, teardown } = await mount(createSystemOneGraphPreset());
  try {
    const problems = root.querySelector(`[aria-label="${uiText('decisionFlow.problemsLabel')}"]`);
    expect(problems).not.toBeNull();
    expect(problems?.getAttribute('data-clean')).toBeNull();
    expect(problems?.textContent).toContain(uiText('decisionFlow.problemsSummary', { orphans: 0, unreachable: 1 }));
    // The terminal-cuts microcopy is always present as a legend.
    expect(problems?.textContent).toContain(uiText('decisionFlow.terminalCutsHint'));
    // Action Surface delivers selected results directly, leaving the historical
    // deliver_result terminal unused; answer routes remain complete.
    expect(root.querySelector('.lk-decision-card__answer[data-orphan]')).toBeNull();
    expect(root.querySelectorAll('.lk-decision-card[data-unreachable]').length).toBe(1);
  } finally {
    await teardown();
  }
});

it('warns about an answer that has no enabled destination (orphan port)', async () => {
  // A single Bool question with no outgoing edges: every answer is an orphan.
  const graph: DecisionGraphV1 = {
    version: 1,
    revision: 0,
    entryNodeId: 'ask',
    maxSteps: 16,
    maxProviderCalls: 16,
    nodes: [
      {
        id: 'ask',
        kind: 'noul',
        prompt: 'Sure?',
        enabled: true,
        order: 0,
        threshold: 0.8,
      },
    ],
    edges: [],
    defaultResponses: [],
  };
  const { root, teardown } = await mount(graph);
  try {
    const problems = root.querySelector(`[aria-label="${uiText('decisionFlow.problemsLabel')}"]`);
    expect(problems?.getAttribute('data-clean')).toBeNull();
    expect(problems?.textContent).toContain('⚠');
    // The orphan warning is present as a per-answer note in the read-only card.
    expect(root.querySelector('.lk-decision-card__answer[data-orphan]')).not.toBeNull();
    const orphanNote = [...root.querySelectorAll('[aria-label]')].find(
      (element) => element.getAttribute('aria-label') === uiText('decisionFlow.warnOrphanPort'),
    );
    expect(orphanNote).not.toBeUndefined();
  } finally {
    await teardown();
  }
});

it('warns about a step the entry can never reach (unreachable node)', async () => {
  // `loose` has no incoming edge from the entry, so BFS never reaches it.
  const graph: DecisionGraphV1 = {
    version: 1,
    revision: 0,
    entryNodeId: 'start',
    maxSteps: 16,
    maxProviderCalls: 16,
    nodes: [
      {
        id: 'start',
        kind: 'noul',
        prompt: 'Go?',
        enabled: true,
        order: 0,
        threshold: 0.8,
      },
      { id: 'done', kind: 'terminal', result: 'completed' },
      {
        id: 'loose',
        kind: 'terminal',
        result: 'blocked',
        reason: 'Never reached',
      },
    ],
    edges: [
      {
        id: 'e-match',
        from: 'start',
        port: 'match',
        to: 'done',
        priority: 0,
        enabled: true,
      },
      {
        id: 'e-non',
        from: 'start',
        port: 'nonmatch',
        to: 'done',
        priority: 1,
        enabled: true,
      },
      {
        id: 'e-err',
        from: 'start',
        port: 'error',
        to: 'done',
        priority: 2,
        enabled: true,
      },
      {
        id: 'e-abs',
        from: 'start',
        port: 'abstain',
        to: 'done',
        priority: 3,
        enabled: true,
      },
    ],
    defaultResponses: [],
  };
  const { root, teardown } = await mount(graph);
  try {
    const problems = root.querySelector(`[aria-label="${uiText('decisionFlow.problemsLabel')}"]`);
    expect(problems?.getAttribute('data-clean')).toBeNull();
    expect(problems?.textContent).toContain('⚠');
    expect(root.querySelector('.lk-decision-card[data-unreachable]')).not.toBeNull();
    const unreachableNote = [...root.querySelectorAll('[aria-label]')].find(
      (element) => element.getAttribute('aria-label') === uiText('decisionFlow.warnUnreachable'),
    );
    expect(unreachableNote).not.toBeUndefined();
    // `start` and `done` are reachable, so no orphan answers on `start`.
    expect(root.querySelector('.lk-decision-card__answer[data-orphan]')).toBeNull();
  } finally {
    await teardown();
  }
});
