import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { Root } from 'react-dom/client';

let readiness: 'configured' | 'unavailable' = 'configured';
mock.module('@/client/lilka/service', () => ({
  trpcClient: {},
  trpc: {
    useUtils: () => ({ messageRouter: { queryExecutorReadiness: { fetch: async () => ({ status: readiness }) } } }),
    commandRouter: {
      queryCommands: {
        useQuery: () => ({
          data: [
            { id: 'deploy-id', name: 'deploy', description: 'Deploy' },
            { id: 'review-id', name: 'review', description: 'Review' },
          ],
        }),
      },
    },
  },
}));
mock.module('@/client/lilka/components/molecules/AttachmentPicker', () => ({
  AttachmentPicker: () => null,
}));
mock.module('@/client/lilka/components/molecules/AgentPicker', () => ({
  AgentPicker: ({ value, onChange, disabled }: any) => (
    <button type="button" aria-label="Trocar agente" disabled={disabled} onClick={() => onChange('agent-b')}>
      {value}
    </button>
  ),
}));
mock.module('@/client/lilka/features/chat/components/AcpOptionsBar', () => ({
  AcpOptionsBar: () => null,
}));
mock.module('@/client/lilka/features/chat/components/ContextWindowControl', () => ({ ContextWindowControl: () => null }));
let root: Root;
let container: HTMLDivElement;
let ChatComposer: typeof import('@/client/lilka/features/chat/components/ChatComposer/ChatComposer')['ChatComposer'];
beforeEach(() => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    Node: browser.Node,
    HTMLElement: browser.HTMLElement,
    HTMLTextAreaElement: browser.HTMLTextAreaElement,
    Event: browser.Event,
    MouseEvent: browser.MouseEvent,
    KeyboardEvent: browser.KeyboardEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = require('react-dom/client');
  ({ ChatComposer } = require('@/client/lilka/features/chat/components/ChatComposer/ChatComposer'));
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
async function fill(value: string) {
  const area = container.querySelector('textarea')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, value);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function choose(text: string) {
  const button = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
  expect(button).toBeDefined();
  await act(async () => button!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
}
async function send() {
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Send"]')!.click());
}
it('preserves a selected Harness command when a file suggestion is inserted', async () => {
  const calls: any[] = [];
  await act(async () =>
    root.render(
      <ChatComposer
        projectId="project-a"
        fileCandidates={[{ path: 'README.md', name: 'README.md' }]}
        onSend={async (...args) => {
          calls.push(args);
        }}
      />,
    ),
  );
  await fill('/dep');
  await choose('deploy');
  await fill('/deploy @READ');
  await choose('README.md');
  await send();
  expect(calls).toHaveLength(1);
  expect(calls[0][2]).toEqual({
    commandId: 'deploy-id',
    commandOrigin: 'harness',
    commandName: 'deploy',
  });
});
for (const reject of [false, true])
  it(`preserves the next command while the previous submission ${reject ? 'fails' : 'succeeds'}`, async () => {
    const calls: any[] = [];
    let settle!: () => void;
    const pending = new Promise<void>((resolve, rejectPromise) => {
      settle = () => (reject ? rejectPromise(new Error('fixture failure')) : resolve());
    });
    await act(async () =>
      root.render(
        <ChatComposer
          projectId="project-a"
          onSend={async (...args) => {
            calls.push(args);
            if (calls.length === 1) await pending;
          }}
        />,
      ),
    );
    await fill('/dep');
    await choose('deploy');
    await send();
    await fill('/rev');
    await choose('review');
    await fill('/review next');
    await act(async () => settle());
    expect(container.querySelector('textarea')!.value).toBe('/review next');
    if (reject) {
      expect(container.querySelector('[role=alert]')?.textContent).toContain('/deploy');
      expect(container.querySelector('[role=alert]')?.textContent).toContain('fixture failure');
    }
    await send();
    expect(calls[1][2]).toEqual({
      commandId: 'review-id',
      commandOrigin: 'harness',
      commandName: 'review',
    });
  });

it('restores the submitted command after an error when no next draft was started', async () => {
  let count = 0;
  const calls: any[] = [];
  await act(async () =>
    root.render(
      <ChatComposer
        projectId="project-a"
        onSend={async (...args) => {
          calls.push(args);
          if (count++ === 0) throw new Error('retry fixture');
        }}
      />,
    ),
  );
  await fill('/dep');
  await choose('deploy');
  await send();
  expect(container.querySelector('textarea')!.value).toBe('/deploy ');
  expect(container.querySelector('[role=alert]')?.textContent).toContain('retry fixture');
  await send();
  expect(calls[1][2]).toEqual({
    commandId: 'deploy-id',
    commandOrigin: 'harness',
    commandName: 'deploy',
  });
});

it('keeps the agent visible and selectable after sending and with an unavailable current agent', async () => {
  const changed: string[] = [];
  const agents: any[] = [
    { id: 'agent-a', name: 'A' },
    { id: 'agent-b', name: 'B' },
  ];
  await act(async () =>
    root.render(<ChatComposer agents={agents} selectedAgentId="agent-a" onAgentChange={(id) => changed.push(id)} onSend={async () => {}} />),
  );
  await fill('Hello');
  await send();
  expect(container.querySelector('[aria-label="Trocar agente"]')?.textContent).toBe('agent-a');
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Trocar agente"]')!.click());
  expect(changed).toEqual(['agent-b']);
  await act(async () => root.render(<ChatComposer agents={agents} selectedAgentId="missing" disabled onAgentChange={(id) => changed.push(id)} />));
  expect(container.querySelector<HTMLButtonElement>('[aria-label="Trocar agente"]')!.disabled).toBe(false);
  await act(async () =>
    root.render(<ChatComposer agents={agents} selectedAgentId="agent-a" agentSelectionDisabled onAgentChange={(id) => changed.push(id)} />),
  );
  expect(container.querySelector<HTMLButtonElement>('[aria-label="Trocar agente"]')!.disabled).toBe(true);
});

it('attaches a pasted image and submits its File bytes with an image-only message', async () => {
  const onSend = mock(async () => undefined);
  await act(async () => root.render(<ChatComposer onSend={onSend} />));
  const file = new File(['pixels'], 'clipboard.png', { type: 'image/png' });
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: {
      items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }],
    },
  });
  await act(async () => container.querySelector('textarea')!.dispatchEvent(event));
  expect(event.defaultPrevented).toBe(true);
  expect(container.textContent).toContain('clipboard.png');
  await send();
  expect(onSend).toHaveBeenCalledWith('', [expect.objectContaining({ file, mimeType: 'image/png' })], undefined);
});

it('shows typed text instantly even when the controlled value prop never echoes back', async () => {
  // Simulates the top-level draft store lagging: the parent receives onValueChange
  // but does not (yet) push the new value back through `value`. The textarea must
  // still reflect the keystrokes locally.
  const seen: string[] = [];
  await act(async () => root.render(<ChatComposer value="" onValueChange={(v) => seen.push(v)} onSend={async () => {}} />));
  await fill('hello world');
  expect(container.querySelector('textarea')!.value).toBe('hello world');
  // Persistence is deferred (debounced) but must eventually fire.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 160));
  });
  expect(seen.at(-1)).toBe('hello world');
});

it('clears the textarea instantly on send without waiting for the controlled value to update', async () => {
  const seen: string[] = [];
  await act(async () => root.render(<ChatComposer value="" onValueChange={(v) => seen.push(v)} onSend={async () => {}} />));
  await fill('a queued thought');
  expect(container.querySelector('textarea')!.value).toBe('a queued thought');
  await send();
  // Local clear is synchronous; the parent's `value` prop is still stale ("").
  expect(container.querySelector('textarea')!.value).toBe('');
  // The empty draft is flushed immediately so the store is emptied.
  expect(seen.at(-1)).toBe('');
});

it('syncs an externally changed value prop (e.g. restored draft) into the textarea', async () => {
  await act(async () => root.render(<ChatComposer value="" onSend={async () => {}} />));
  await act(async () => root.render(<ChatComposer value="restored draft" onSend={async () => {}} />));
  expect(container.querySelector('textarea')!.value).toBe('restored draft');
});

it('fires onSend synchronously on Enter and clears the textarea in the same tick (no rAF gate)', async () => {
  // Regression: pressing Enter must invoke onSend without an intervening
  // requestAnimationFrame/await, so the optimistic user bubble can render on
  // the same frame the composer clears. We dispatch the keydown WITHOUT
  // flushing timers, then assert onSend already ran and the textarea is empty.
  let sendCalled = false;
  const seenText: string[] = [];
  await act(async () =>
    root.render(
      <ChatComposer
        onSend={async (text) => {
          sendCalled = true;
          seenText.push(text);
        }}
      />,
    ),
  );
  await fill('instant bubble');

  const area = container.querySelector('textarea')!;
  await act(async () => {
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });

  // onSend fired and the local textarea cleared without waiting on a rAF/timer.
  expect(sendCalled).toBe(true);
  expect(seenText).toEqual(['instant bubble']);
  expect(container.querySelector('textarea')!.value).toBe('');
});

it('starts a persistent goal from the composer dialog', async () => {
  const onSend = mock(async () => undefined);
  await act(async () => root.render(<ChatComposer goalEnabled onSend={onSend} />));
  const goalButton = container.querySelector<HTMLButtonElement>('button[aria-label="Set goal"]');
  expect(goalButton).not.toBeNull();
  await act(async () => goalButton!.click());
  const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
  const objective = dialog.querySelector('textarea')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(objective, 'ship the release');
    objective.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const start = [...dialog.querySelectorAll('button')].find((button) => button.textContent?.includes('Start goal'))!;
  await act(async () => start.click());
  expect(onSend).toHaveBeenCalledWith('/goal ship the release', [], undefined);
});

it('preserves the visible draft and attachments when no executor is configured', async () => {
  readiness = 'unavailable';
  const onSend = mock(async () => {});
  await act(async () =>
    root.render(
      <ChatComposer
        selectedAgentId="00000000-0000-0000-0000-000000000501"
        agents={[{ id: '00000000-0000-0000-0000-000000000501', name: 'QA' }]}
        value="keep this draft"
        onSend={onSend}
      />,
    ),
  );
  await send();
  expect(onSend).not.toHaveBeenCalled();
  expect(container.querySelector('textarea')!.value).toBe('keep this draft');
  expect(container.querySelector('a[href*="section=providers"]')).not.toBeNull();
  readiness = 'configured';
});

it('suppresses the rectangular textarea focus outline and scopes transparent textarea reset to the composer input', async () => {
  const { readFileSync } = await import('node:fs');
  const path = await import('node:path');
  await act(async () => root.render(<ChatComposer onSend={async () => {}} />));
  const composerInput = container.querySelector('textarea[data-composer-input="true"]');
  expect(composerInput).not.toBeNull();

  const clientRoot = path.resolve(import.meta.dir, '../../../../../../src/client/lilka');
  const moduleCss = readFileSync(path.join(clientRoot, 'features/chat/components/ChatComposer/ChatComposer.module.css'), 'utf8');
  const globalsCss = readFileSync(path.join(clientRoot, 'globals.css'), 'utf8');

  expect(moduleCss).toMatch(/\.composerTextarea:focus,\s*\.composerTextarea:focus-visible\s*\{[^}]*outline:\s*none;/);
  expect(moduleCss).toMatch(/\.composerShell:focus-within\s*\{[^}]*border-color:/);
  expect(globalsCss).toContain('.lk-chat-composer textarea[data-composer-input="true"]');
  expect(globalsCss).not.toMatch(/\.lk-chat-composer textarea\s*\{/);
});
