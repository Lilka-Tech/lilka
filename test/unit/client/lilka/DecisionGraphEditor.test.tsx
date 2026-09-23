import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';

const blank = (): DecisionGraphV1 => ({ version: 1, revision: 0, entryNodeId: null, maxSteps: 16, maxProviderCalls: 16, nodes: [], edges: [] });
async function renderEditor(
  run: (ui: {
    root: HTMLDivElement;
    graph: () => DecisionGraphV1;
    click: (name: string) => Promise<void>;
    input: (name: string, value: string) => Promise<void>;
  }) => Promise<void>,
  availableTools?: string[],
) {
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
  let graph = blank();
  const redraw = async () =>
    act(async () =>
      reactRoot.render(
        <DecisionGraphEditor
          graph={graph}
          availableTools={availableTools}
          onChange={(next) => {
            graph = next;
            void redraw();
          }}
        />,
      ),
    );
  const click = async (name: string) => {
    const button = [...root.querySelectorAll('button')].find((item) => item.textContent?.trim() === name);
    expect(button).toBeDefined();
    await act(async () => button?.click());
  };
  const input = async (name: string, value: string) => {
    const element = root.querySelector(`[aria-label="${name}"]`) as HTMLInputElement | HTMLSelectElement;
    expect(element).toBeDefined();
    await act(async () => {
      if (element.tagName === 'SELECT') {
        element.value = value;
        element.dispatchEvent(new browser.Event('change', { bubbles: true }));
      } else {
        const prototype = element.tagName === 'TEXTAREA' ? browser.HTMLTextAreaElement.prototype : browser.HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
        element.dispatchEvent(new browser.Event('input', { bubbles: true }));
      }
    });
  };
  try {
    await redraw();
    await run({ root, graph: () => graph, click, input });
  } finally {
    await act(async () => reactRoot.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
}

it('adds typed questions and sets the first step as entry (CSOL-06/07/08)', async () =>
  renderEditor(async ({ graph, click }) => {
    await click('Adicionar Pergunta de escolha');
    await click('Adicionar Pergunta sim/não');
    await click('Adicionar Pergunta de pontuação');
    expect(graph().nodes.map((node) => node.kind)).toEqual(['choice', 'noul', 'score']);
    expect(graph().entryNodeId).toBe(graph().nodes[0]?.id);
  }));

it('edits a Noul threshold and disables its question (CSOL-07/18)', async () =>
  renderEditor(async ({ graph, click, input, root }) => {
    await click('Adicionar Pergunta sim/não');
    await input('True threshold', '0.95');
    expect(graph().nodes[0]).toMatchObject({ kind: 'noul', threshold: 0.95 });
    const checkbox = root.querySelector('[aria-label="Question enabled"]') as HTMLInputElement;
    await act(async () => checkbox.click());
    expect(graph().nodes[0]).toMatchObject({ enabled: false });
  }));

it('connects a result by accessible controls and changes priority (CSOL-09)', async () =>
  renderEditor(async ({ graph, click, input }) => {
    await click('Adicionar Pergunta sim/não');
    await click('Adicionar Encerrar');
    const [first, second] = graph().nodes;
    await input('Connection source', first.id);
    await input('Connection result', 'match');
    await input('Connection target', second.id);
    await click('Connect');
    expect(graph().edges[0]).toMatchObject({ from: first.id, port: 'match', to: second.id, priority: 0 });
    await input(`Priority ${graph().edges[0].id}`, '7');
    expect(graph().edges[0].priority).toBe(7);
  }));

it('deletes a step and its connections (CSOL-03/09)', async () =>
  renderEditor(async ({ graph, click, input }) => {
    await click('Adicionar Pergunta sim/não');
    await click('Adicionar Encerrar');
    const [first, second] = graph().nodes;
    await input('Connection source', first.id);
    await input('Connection result', 'match');
    await input('Connection target', second.id);
    await click('Connect');
    await click('Delete step');
    expect(graph().nodes.map((node) => node.id)).toEqual([first.id]);
    expect(graph().edges).toEqual([]);
  }));

it('edits Choice options and Score ranges as graph data (CSOL-06/08)', async () =>
  renderEditor(async ({ graph, click, input }) => {
    await click('Adicionar Pergunta de escolha');
    await input('Choice options', 'accept: Accept\nreject: Reject');
    expect(graph().nodes[0]).toMatchObject({
      options: [
        { id: 'accept', description: 'Accept' },
        { id: 'reject', description: 'Reject' },
      ],
    });
    await click('Adicionar Pergunta de pontuação');
    await input('Score ranges', 'low: 0: 0.4\nhigh: 0.5: 1');
    expect(graph().nodes[1]).toMatchObject({
      ranges: [
        { id: 'low', minimum: 0, maximum: 0.4 },
        { id: 'high', minimum: 0.5, maximum: 1 },
      ],
    });
  }));

it('removes a connection without altering the remaining steps (CSOL-03/09)', async () =>
  renderEditor(async ({ graph, click, input }) => {
    await click('Adicionar Pergunta sim/não');
    await click('Adicionar Encerrar');
    const [first, second] = graph().nodes;
    await input('Connection source', first.id);
    await input('Connection result', 'match');
    await input('Connection target', second.id);
    await click('Connect');
    await click('Delete connection');
    expect(graph().edges).toEqual([]);
    expect(graph().nodes).toHaveLength(2);
  }));

it('edits dynamic Choice catalogs and routes their result port (CSOL-06/09)', async () =>
  renderEditor(async ({ graph, click, input, root }) => {
    await click('Adicionar Pergunta de escolha');
    const source = root.querySelector('[aria-label="Source authorized_tools"]') as HTMLInputElement;
    await act(async () => source.click());
    expect(graph().nodes[0]).toMatchObject({ sources: ['authorized_tools'] });
    await click('Adicionar Encerrar');
    const [first, second] = graph().nodes;
    await input('Connection source', first.id);
    await input('Connection result', 'authorized_tools');
    await input('Connection target', second.id);
    await click('Connect');
    expect(graph().edges[0]).toMatchObject({ port: 'authorized_tools', to: second.id });
  }));

it('recreates a schema_arguments selected route through diagram controls (CSOL-09)', async () =>
  renderEditor(async ({ graph, click, input, root }) => {
    await click('Adicionar Pergunta de escolha');
    const source = root.querySelector('[aria-label="Source schema_arguments"]') as HTMLInputElement;
    await act(async () => source.click());
    await click('Adicionar Executar Tool');
    const [choice, tool] = graph().nodes;
    await input('Connection source', choice.id);
    await input('Connection result', 'selected');
    await input('Connection target', tool.id);
    await click('Connect');
    expect(graph().edges[0]).toMatchObject({ from: choice.id, port: 'selected', to: tool.id });
    expect(root.querySelector(`[aria-label="Connect ${choice.id} selected"]`)).not.toBeNull();
  }));

it('offers authorized Tool IDs and warns when a fixed Tool is unavailable (CSOL-22/24)', async () =>
  renderEditor(
    async ({ graph, click, input, root }) => {
      await click('Adicionar Executar Tool');
      expect(root.querySelector('[role="alert"]')?.textContent).toContain('Tool tool.id is unavailable in this Agent');
      expect([...root.querySelectorAll('#decision-available-tools option')].map((option) => option.getAttribute('value'))).toEqual(['safe_search']);
      await input('Tool ID', 'safe_search');
      expect(graph().nodes[0]).toMatchObject({ kind: 'tool', toolId: 'safe_search' });
      expect(root.querySelector('[role="alert"]')).toBeNull();
    },
    ['safe_search'],
  ));

it('redirects and disables a connection without deleting it (CSOL-09/18)', async () =>
  renderEditor(async ({ graph, click, input, root }) => {
    await click('Adicionar Pergunta sim/não');
    await click('Adicionar Encerrar');
    await click('Adicionar Encerrar');
    const [first, second, third] = graph().nodes;
    await input('Connection source', first.id);
    await input('Connection result', 'match');
    await input('Connection target', second.id);
    await click('Connect');
    const edgeId = graph().edges[0].id;
    await input(`Target ${edgeId}`, third.id);
    expect(graph().edges[0].to).toBe(third.id);
    const checkbox = root.querySelector(`[aria-label="Enabled ${edgeId}"]`) as HTMLInputElement;
    await act(async () => checkbox.click());
    expect(graph().edges[0]).toMatchObject({ enabled: false, to: third.id });
  }));
