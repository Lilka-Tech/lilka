import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { emptyHookDraft, HookActionEditor, type HookDraft, redactProtectedEditorValue } from '@/client/lilka/features/hooks';

async function render(
  check: (
    container: HTMLDivElement,
    change: (label: string, value: string | boolean) => Promise<void>,
    click: (text: string) => Promise<void>,
  ) => Promise<void>,
  props: Parameters<typeof HookActionEditor>[0] = {},
) {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<HookActionEditor {...props} />));
    await check(
      container,
      async (label, value) =>
        act(async () => {
          const control = container.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[aria-label="${label}"]`)!;
          if (control instanceof browser.HTMLInputElement && control.type === 'checkbox') {
            if (control.checked !== Boolean(value)) control.click();
            return;
          }
          const prototype =
            control instanceof browser.HTMLTextAreaElement
              ? browser.HTMLTextAreaElement.prototype
              : control instanceof browser.HTMLSelectElement
                ? browser.HTMLSelectElement.prototype
                : browser.HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(control, String(value));
          control.dispatchEvent(new browser.Event(control instanceof browser.HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
          if (!(control instanceof browser.HTMLSelectElement)) control.dispatchEvent(new browser.Event('change', { bubbles: true }));
        }),
      async (text) => act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === text)!.click()),
    );
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
}

it('edits resolution', async () => {
  let value!: HookDraft;
  await render(
    async (_c, change) => {
      await change('Hook resolution', 'compose');
      expect(value.resolution).toBe('compose');
    },
    {
      onChange: (draft) => {
        value = draft;
      },
    },
  );
});
it('edits enabled state', async () => {
  let value!: HookDraft;
  await render(
    async (container) => {
      const toggle = container.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Hook enabled"]')!;
      expect(toggle.getAttribute('aria-checked')).toBe('true');
      await act(async () => toggle.click());
      expect(value.enabled).toBe(false);
      expect(container.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Hook enabled"]')?.getAttribute('aria-checked')).toBe('false');
    },
    {
      onChange: (draft) => {
        value = draft;
      },
    },
  );
});
it('renders an action field diagnostic', async () =>
  render(async (container) => expect(container.querySelector('[data-field="actions.0.config.inputTemplate"]')?.textContent).toBe('Invalid prompt'), {
    diagnostics: { 'actions.0.config.inputTemplate': 'Invalid prompt' },
  }));
it('defaults to a single agent action', async () => {
  let value: HookDraft | undefined;
  await render(
    async (container) => {
      expect(container.querySelector('[data-action-kind="agent"]')).not.toBeNull();
      expect((value ?? emptyHookDraft()).actions).toHaveLength(1);
      expect((value ?? emptyHookDraft()).actions[0].kind).toBe('agent');
    },
    {
      onChange: (draft) => {
        value = draft;
      },
    },
  );
});
// Creatable choices for a message event: agency and script (agent is the default).
for (const choice of ['agency', 'script'] as const) {
  it(`selects the ${choice} Action kind`, async () => {
    let value!: HookDraft;
    await render(
      async (container, change) => {
        await change('Action kind', choice);
        expect(value.actions).toHaveLength(1);
        expect(value.actions[0].kind).toBe(choice);
        expect(container.querySelector(`[data-action-kind="${choice}"]`)).not.toBeNull();
      },
      {
        onChange: (draft) => {
          value = draft;
        },
      },
    );
  });
}
it('selects the compression Action kind in the context_compression_before event', async () => {
  let value!: HookDraft;
  await render(
    async (container, change) => {
      await change('Action kind', 'compression');
      expect(value.actions).toHaveLength(1);
      // Compression maps to a transform action referencing the native "compression" behavior.
      expect(value.actions[0].kind).toBe('transform');
      expect(value.actions[0].reference).toBe('compression');
      expect(container.querySelector('[data-action-kind="transform"]')).not.toBeNull();
    },
    {
      initial: { ...emptyHookDraft(), event: 'context_compression_before' },
      onChange: (draft) => {
        value = draft;
      },
    },
  );
});
// Legacy kinds are no longer creatable choices, but a saved rule that already uses them stays editable.
for (const kind of ['command', 'tool', 'mcp', 'retrieval', 'transform'] as const) {
  it(`keeps editing an existing ${kind} Action`, async () => {
    await render(
      async (container) => {
        expect(container.querySelector(`[data-action-kind="${kind}"]`)).not.toBeNull();
      },
      {
        initial: {
          ...emptyHookDraft(),
          actions: [
            {
              id: `${kind}-action`,
              kind,
              enabled: true,
              order: 1,
              reference: '',
              input: '',
              failurePolicy: 'stop' as const,
            },
          ],
        },
      },
    );
  });
}
it('starts with exactly one action', () => expect(emptyHookDraft().actions).toHaveLength(1));
it('edits Action reference', async () => {
  let value!: HookDraft;
  const initial = {
    ...emptyHookDraft(),
    actions: [
      {
        id: 'draft-1',
        kind: 'tool' as const,
        enabled: true,
        order: 1,
        reference: '',
        input: '',
        failurePolicy: 'stop' as const,
      },
    ],
  };
  await render(
    async (_c, change) => {
      await change('draft-1 reference', 'tool.read');
      expect(value.actions[0]).toMatchObject({
        reference: 'tool.read',
        // Failure handling is fixed to stop; no per-action failure policy control.
        failurePolicy: 'stop',
      });
    },
    {
      initial,
      tools: [{ id: 'tool.read', name: 'Read' }],
      onChange: (draft) => {
        value = draft;
      },
    },
  );
});
it('redacts protected values', () => {
  expect(redactProtectedEditorValue('token=abc')).toBe('[REDACTED]');
  expect(redactProtectedEditorValue('public-id')).toBe('public-id');
});
it('edits an Agent selection and prompt with an event-variable preview', async () => {
  let value!: HookDraft;
  const initial = {
    ...emptyHookDraft(),
    actions: [
      {
        id: 'agent-action',
        kind: 'agent' as const,
        enabled: true,
        order: 1,
        reference: '',
        input: '',
        promptTemplate: '',
        failurePolicy: 'stop' as const,
      },
    ],
  };
  await render(
    async (container, change) => {
      await change('agent-action agent', 'agent-1');
      await change('agent-action prompt template', 'Handle {{event.name}}');
      expect(value.actions[0]).toMatchObject({
        reference: 'agent-1',
        promptTemplate: 'Handle {{event.name}}',
      });
      // The engine is no longer shown here — the delegated Agent runs with its own configured engine.
      expect(container.textContent).not.toContain('Engine: Fast');
      expect(container.textContent).toContain('{{event.name}}');
      expect(container.querySelector('[aria-label="agent-action prompt preview"]')?.textContent).toBe('Handle user_message_before');
    },
    {
      initial,
      agents: [{ id: 'agent-1', name: 'Normal Agent', engine: 'Fast' }],
      onChange: (draft) => {
        value = draft;
      },
    },
  );
});
it('edits a registered script and keeps invalid argument drafts with redacted preview', async () => {
  let value!: HookDraft;
  const initial = {
    ...emptyHookDraft(),
    actions: [
      {
        id: 'script-action',
        kind: 'script' as const,
        enabled: true,
        order: 1,
        reference: '',
        input: '',
        scriptArgs: '[]',
        timeoutMs: 1000,
        outputLimit: 100,
        failurePolicy: 'stop' as const,
      },
    ],
  };
  await render(
    async (container, change) => {
      await change('script-action script', 'skill-1:cleanup');
      await change('script-action args', '{invalid token=private');
      await change('script-action timeout', '2000');
      await change('script-action output limit', '64');
      expect(value.actions[0]).toMatchObject({
        reference: 'skill-1:cleanup',
        scriptArgs: '{invalid token=private',
        timeoutMs: 2000,
        outputLimit: 64,
      });
      expect(container.querySelector('[aria-label="script-action args"]')?.textContent).toContain('{invalid token=private');
      expect(container.querySelector('[aria-label="script-action script preview"]')?.textContent).toBe('[REDACTED]');
      expect(container.querySelector('[aria-label="script-action code"]')).toBeNull();
    },
    {
      initial,
      scripts: [
        {
          id: 'skill-1:cleanup',
          name: 'Cleanup',
          cwd: '/project',
          permission: 'allowed',
        },
      ],
      onChange: (draft) => {
        value = draft;
      },
    },
  );
});
it('shows a field diagnostic while retaining an invalid Agent prompt draft', async () => {
  let value!: HookDraft;
  const initial = {
    ...emptyHookDraft(),
    actions: [
      {
        id: 'agent-action',
        kind: 'agent' as const,
        enabled: true,
        order: 1,
        reference: 'agent-1',
        input: '',
        promptTemplate: '',
        failurePolicy: 'stop' as const,
      },
    ],
  };
  await render(
    async (container, change) => {
      await change('agent-action prompt template', '{{unsupported}}');
      expect(value.actions[0].promptTemplate).toBe('{{unsupported}}');
      expect(container.querySelector('[aria-label="agent-action prompt preview"]')?.textContent).toBe('Unsupported prompt variable');
      expect(container.querySelector('[data-field="actions.0.config.inputTemplate"]')?.textContent).toBe('Invalid prompt');
    },
    {
      initial,
      diagnostics: { 'actions.0.config.inputTemplate': 'Invalid prompt' },
      onChange: (draft) => {
        value = draft;
      },
    },
  );
});

it('keeps deterministic conditions editable without a System 1 prelude surface', async () => {
  await render(async (container) => {
    expect(container.textContent).not.toContain('System 1');
    expect(container.querySelector('.lk-hook-editor__decision-prelude')).toBeNull();
    const condition = container.querySelector<HTMLTextAreaElement>('textarea[aria-label*="ondition"]');
    expect(condition).not.toBeNull();
    expect(JSON.parse(condition!.placeholder)).toEqual({ op: 'gte', path: 'conversation.userMessageCount', value: 1 });
    expect(container.querySelectorAll('optgroup')).toHaveLength(0);
  });
});

const compressionAgentDraft = (engineSource?: 'agent' | 'conversation', reference = 'compressor'): HookDraft => ({
  ...emptyHookDraft(),
  event: 'context_compression_before',
  actions: [
    {
      id: 'cmp-1',
      kind: 'agent',
      enabled: true,
      order: 1,
      reference,
      input: '',
      failurePolicy: 'stop',
      ...(engineSource ? { engineSource } : {}),
    },
  ],
});

it('shows the engine source for compression agent Hooks and updates it', async () => {
  let value!: HookDraft;
  await render(
    async (container, change) => {
      const hint = () => container.querySelector('[aria-label="cmp-1 engine source"]');
      expect(hint()?.getAttribute('data-engine-source')).toBe('conversation');
      expect(hint()?.textContent).toContain('Conversation agent engine');
      await change('cmp-1 compression engine', 'agent');
      expect(value.actions[0].engineSource).toBe('agent');
      expect(hint()?.getAttribute('data-engine-source')).toBe('agent');
    },
    {
      initial: compressionAgentDraft('conversation'),
      agents: [{ id: 'compressor', name: 'Compressor', engine: '—' }],
      onChange: (draft) => {
        value = draft;
      },
    },
  );
});
it('does not show engine source outside compression events', async () =>
  render(async (container) => expect(container.querySelector('[aria-label="cmp-1 engine source"]')).toBeNull(), {
    initial: { ...compressionAgentDraft('agent'), event: 'user_message_before' },
  }));
it('shows the output contract hint for the selected agent', async () =>
  render(
    async (container) => {
      const group = container.querySelector('[aria-label="cmp-1 agent io profile"]');
      expect(group?.getAttribute('data-output-contract')).toBe('context-compression');
      expect(group?.textContent).toContain('Output contract: context-compression (v1)');
      expect(container.querySelector('[data-output-contract-mismatch]')).toBeNull();
    },
    {
      initial: compressionAgentDraft('agent'),
      agents: [{ id: 'compressor', name: 'Compressor', engine: '—', ioProfile: { outputContract: { id: 'context-compression', version: 1 } } }],
    },
  ));
it('warns when a compression Hook agent declares another output contract', async () =>
  render(async (container) => expect(container.querySelector('[data-output-contract-mismatch="true"]')?.textContent).toContain('"context-compression"'), {
    initial: compressionAgentDraft('agent'),
    agents: [{ id: 'compressor', name: 'Compressor', engine: '—', ioProfile: { outputContract: { id: 'other', version: 2 } } }],
  }));
it('omits io hints when the agent has no I/O profile', async () =>
  render(async (container) => expect(container.querySelector('[aria-label="cmp-1 agent io profile"]')).toBeNull(), {
    initial: compressionAgentDraft('agent'),
    agents: [{ id: 'compressor', name: 'Compressor', engine: '—' }],
  }));
