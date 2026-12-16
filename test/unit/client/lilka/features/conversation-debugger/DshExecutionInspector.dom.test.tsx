import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';

const mountedRoots: Array<{ root: Root; host: HTMLElement }> = [];
let happyWindow: Window | null = null;

beforeEach(() => {
  happyWindow = new Window();
  Object.assign(globalThis, {
    window: happyWindow,
    document: happyWindow.document,
    navigator: happyWindow.navigator,
    HTMLElement: happyWindow.HTMLElement,
    Node: happyWindow.Node,
    SVGElement: happyWindow.SVGElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
});

afterEach(async () => {
  for (const { root, host } of mountedRoots.splice(0)) {
    await act(async () => root.unmount());
    host.remove();
  }
  happyWindow?.happyDOM.abort();
  happyWindow = null;
});

describe('DshExecutionInspector DOM', () => {
  it('displays the full JSON sent to the model and switches to hook before/after diff when clicking a hook node', async () => {
    const [{ createRoot }, { DshExecutionInspector }] = await Promise.all([
      import('react-dom/client'),
      import('@/client/lilka/features/conversation-debugger/DshExecutionInspector'),
    ]);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    mountedRoots.push({ root, host });

    await act(async () =>
      root.render(
        createElement(DshExecutionInspector, {
          events: [
            {
              id: 'ev-h1',
              sequence: 1,
              type: 'hook.action.completed',
              occurredAt: '2026-12-15T14:00:00.010Z',
              payload: {
                event: 'user_message_before',
                timingMs: 12,
                metadata: {
                  inspection: {
                    hookRef: '.agents/hooks/user_message_before/inject_project_brief.ts',
                    hookName: 'inject_project_brief',
                    eventName: 'user_message_before',
                    outcome: 'injected',
                    before: { prompt: 'Hello', contextSections: { instructions: [] } },
                    after: { prompt: 'Hello', contextSections: { instructions: ['Injected brief!'] } },
                    mutations: [{ kind: 'context.append', section: 'instructions', content: 'Injected brief!', charsAdded: 15 }],
                  },
                },
              },
            },
            {
              id: 'ev-m1',
              sequence: 2,
              type: 'model.request',
              modelCallId: 'mc-1',
              occurredAt: '2026-12-15T14:00:00.050Z',
              payload: { snapshotId: 's-1', model: 'deepseek-reasoner' },
            },
          ],
          snapshots: [
            {
              id: 's-1',
              modelCallId: 'mc-1',
              createdAt: '2026-12-15T14:00:00.050Z',
              context: {
                modelInput: {
                  systemPrompt: 'You are Lilkagent. Injected brief!',
                  messages: [{ role: 'user', content: 'Hello' }],
                },
                requestMetadata: {
                  model: { name: 'deepseek-reasoner' },
                },
              },
            },
          ],
        }),
      ),
    );

    // Default selection focuses the LLM node with its JSON sent to the agent
    expect(host.textContent).toContain('JSON Enviado ao Agente');
    expect(host.textContent).toContain('You are Lilkagent. Injected brief!');

    // Click the hook node to inspect before vs after + injected content
    const hookRow = host.querySelector('[data-dsh-node="hook"]') as HTMLElement | null;
    expect(hookRow).not.toBeNull();
    await act(async () => {
      hookRow?.click();
    });

    expect(host.textContent).toContain('O que o hook injetou / fez');
    expect(host.textContent).toContain('Injected brief!');
    expect(host.textContent).toContain('Antes do Hook');
    expect(host.textContent).toContain('Depois do Hook');
  });

  it('synthesizes timeline and waterfall for imported conversations without traces and opens deep inspect JSON', async () => {
    const [{ createRoot }, { DshExecutionInspector }] = await Promise.all([
      import('react-dom/client'),
      import('@/client/lilka/features/conversation-debugger/DshExecutionInspector'),
    ]);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    mountedRoots.push({ root, host });

    await act(async () =>
      root.render(
        createElement(DshExecutionInspector, {
          events: [],
          snapshots: [],
          messages: [
            {
              id: 'm-user-1',
              role: 'user',
              content: 'Audit home persistence and run tests.',
              createdAt: '2026-12-12T10:00:00.000Z',
            },
            {
              id: 'm-asst-1',
              role: 'assistant',
              content: 'Audit done.',
              createdAt: '2026-12-12T10:00:05.000Z',
              streamParts: [
                { type: 'reasoning', text: 'Checking files first.' },
                { type: 'tool-call', toolCallId: 'tc-imp-1', toolName: 'read_file', input: { path: 'home-onboarding-state.ts' } },
                { type: 'tool-result', toolCallId: 'tc-imp-1', toolName: 'read_file', output: { ok: true } },
                { type: 'text', text: 'Audit done.' },
              ],
            },
          ],
        }),
      ),
    );

    // Waterfall nodes synthesized for LLM turn and child tool call
    expect(host.querySelector('[data-dsh-node="llm"]')).not.toBeNull();
    expect(host.querySelector('[data-dsh-node="tool"]')).not.toBeNull();
    expect(host.textContent).toContain('read_file');

    // Open "Inspecionar a fundo" and verify reconstructed JSON banner & message content
    const deepBtn = host.querySelector('[data-deep-inspect-trigger="true"]') as HTMLButtonElement | null;
    expect(deepBtn).not.toBeNull();
    await act(async () => {
      deepBtn?.click();
    });
    expect(host.querySelector('[data-deep-inspect-panel="true"]')).not.toBeNull();
    expect(host.textContent).toContain('Reconstruído do histórico (importado)');
    expect(host.textContent).toContain('Audit home persistence and run tests.');
  });

  it('shows exact provider HTTP JSON with multi-step round-trip switcher in deep inspect', async () => {
    const [{ createRoot }, { DshExecutionInspector }] = await Promise.all([
      import('react-dom/client'),
      import('@/client/lilka/features/conversation-debugger/DshExecutionInspector'),
    ]);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    mountedRoots.push({ root, host });

    await act(async () =>
      root.render(
        createElement(DshExecutionInspector, {
          events: [
            {
              id: 'ev-exact',
              sequence: 1,
              type: 'model.request',
              modelCallId: 'mc-exact',
              occurredAt: '2026-12-15T15:00:00.000Z',
              payload: { snapshotId: 'snap-exact', model: 'gpt-5' },
            },
          ],
          snapshots: [
            {
              id: 'snap-exact',
              modelCallId: 'mc-exact',
              transportCaptureLevel: 'exact_transport',
              createdAt: '2026-12-15T15:00:00.000Z',
              context: {
                modelInput: { messages: [{ role: 'user', content: 'Hi' }] },
                exactProviderRequest: { model: 'gpt-5', temperature: 0.2, messages: [{ role: 'user', content: 'Step-1-Exact-Wire' }] },
                providerRequestSteps: [
                  { stepIndex: 0, body: { model: 'gpt-5', messages: [{ role: 'user', content: 'Step-1-Exact-Wire' }] } },
                  { stepIndex: 1, body: { model: 'gpt-5', messages: [{ role: 'tool', content: 'Step-2-Tool-Result-Wire' }] } },
                ],
              },
            },
          ],
        }),
      ),
    );

    const deepBtn = host.querySelector('[data-deep-inspect-trigger="true"]') as HTMLButtonElement | null;
    await act(async () => {
      deepBtn?.click();
    });
    expect(host.textContent).toContain('Transporte exato (HTTP JSON)');
    expect(host.textContent).toContain('Step-1-Exact-Wire');

    const step2Tab = [...host.querySelectorAll('button[role="tab"]')].find((btn) => btn.textContent?.trim() === 'Step 2') as HTMLButtonElement | undefined;
    expect(step2Tab).toBeDefined();
    await act(async () => {
      step2Tab?.click();
    });
    expect(host.textContent).toContain('Step-2-Tool-Result-Wire');
  });
});
