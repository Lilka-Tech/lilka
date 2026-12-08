import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

let queryError: Error | null = null;
let savedDefinitions: Array<Record<string, unknown>> = [];
let definitionsByOwner: Record<string, Array<Record<string, unknown>>> | null = null;
let mutationError: Error | null = null;
let mutationInput: Record<string, unknown> | null = null;
let nextSavedDefinition: Record<string, unknown> | null = null;
let previewData: Record<string, unknown> | undefined;
let validationDiagnostics: Array<{ path: string; code: string }> = [];

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ projectRouter: { invalidate: async () => undefined } }),
    projectRouter: { cloneLocalProjectSnapshot: { useMutation: () => ({ isPending: false, mutateAsync: async () => ({ id: 'owned-copy' }) }) } },
    agentRouter: {
      queryAgents: {
        useQuery: () => ({
          data: [
            {
              id: '00000000-0000-4000-8000-000000000010',
              name: 'Normal Agent',
              executionSequence: [{ name: 'Fast' }],
              scopeProjectId: '00000000-0000-4000-8000-000000000020',
            },
          ],
        }),
      },
    },
    agencyRouter: {
      queryAgencies: {
        useQuery: () => ({ data: [] }),
      },
    },
    userSettingsRouter: {
      queryUserSettings: {
        useQuery: () => ({
          data: { id: '00000000-0000-4000-8000-000000000030' },
        }),
      },
    },
    skillRouter: {
      querySkills: {
        useQuery: () => ({
          data: [
            {
              id: '00000000-0000-4000-8000-000000000040',
              name: 'Ops',
              originProjectId: '00000000-0000-4000-8000-000000000020',
              files: [
                {
                  path: 'manifest.json',
                  content: '{"scripts":[{"name":"cleanup"}]}',
                },
              ],
            },
          ],
        }),
      },
    },
    hookConfigurationRouter: {
      listHooks: {
        useQuery: ({ owner }: { owner: HookOwner }) => {
          const definitions = () => definitionsByOwner?.[`${owner.type}:${owner.id}`] ?? savedDefinitions;
          return {
            data: queryError ? undefined : [...definitions()],
            error: queryError,
            refetch: async () => ({ data: definitions() }),
          };
        },
      },
      createHook: {
        useMutation: () => ({
          mutateAsync: async (input: Record<string, unknown>) => {
            mutationInput = input;
            if (mutationError) throw mutationError;
            if (nextSavedDefinition) savedDefinitions = [nextSavedDefinition];
            return savedDefinitions[0];
          },
        }),
      },
      updateHook: {
        useMutation: () => ({
          mutateAsync: async (input: Record<string, unknown>) => {
            mutationInput = input;
            if (mutationError) throw mutationError;
            return savedDefinitions[0];
          },
        }),
      },
      validateHookDraft: {
        useMutation: () => ({
          mutateAsync: async () => ({
            valid: validationDiagnostics.length === 0,
            diagnostics: validationDiagnostics,
          }),
        }),
      },
      simulateHookDraft: {
        useMutation: () => ({
          isPending: false,
          mutateAsync: async () =>
            previewData ?? {
              definitions: [],
              resolution: { winnerId: null, disabled: false },
            },
        }),
      },
      previewEffectiveHooks: {
        useQuery: () => ({ data: previewData, refetch: async () => undefined }),
      },
      inspectHookExecutions: { useQuery: () => ({ data: { items: [] } }) },
    },
  },
}));

import {
  emptyHookDraft,
  fromSavedDefinition,
  type HookDraft,
  type HookOwner,
  hookOwner,
  ScopedHookConfiguration,
  scopeContext,
  toMutationDraft,
} from '@/client/lilka/features/hooks';

async function render(owner: HookOwner, inheritedScopes: Array<'user' | 'project' | 'agent'> = [], usePersist = true, event = 'user_message_before') {
  const saved: HookOwner[] = [];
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
  await act(async () =>
    root.render(<ScopedHookConfiguration owner={owner} inheritedScopes={inheritedScopes} onPersist={usePersist ? (value) => saved.push(value) : undefined} />),
  );
  // Event navigation is a single dropdown; selecting an event renders its lane (always open).
  await act(async () => selectEvent(container, browser, event));
  await act(async () => {
    const addButton = [...container.querySelectorAll<HTMLButtonElement>('.lk-scoped-hooks__phase-content button')].find((button) =>
      button.textContent?.includes('Adicionar outra ação neste evento'),
    );
    addButton?.click();
  });
  return { container, saved, browser, root };
}

/** Selects an event in the grouped dropdown and dispatches the change. */
async function selectEvent(container: HTMLElement, browser: Window, event: string) {
  const select = container.querySelector<HTMLSelectElement>('[data-hook-event-select]');
  if (!select) return;
  select.value = event;
  select.dispatchEvent(new browser.Event('change', { bubbles: true }));
}

// The single action is auto-seeded as an "agent" kind with an empty reference.
// Saving/simulating requires a valid reference, so select the known test agent.
async function selectNewActionAgent(view: { container: HTMLElement; browser: Window }) {
  const select = [...view.container.querySelectorAll<HTMLSelectElement>('select')].find((element) => element.getAttribute('aria-label')?.endsWith(' agent'));
  if (!select) return;
  await act(async () => {
    select.value = '00000000-0000-4000-8000-000000000010';
    select.dispatchEvent(new view.browser.Event('change', { bubbles: true }));
  });
}

for (const type of ['user', 'project', 'agent'] as const)
  it(`writes the ${type} owner`, async () => {
    const view = await render(hookOwner(type, `${type}-id`));
    try {
      await act(async () => [...view.container.querySelectorAll('button')].find((button) => button.textContent === `Save ${type} Hook`)!.click());
      expect(view.saved).toEqual([{ type, id: `${type}-id` }]);
    } finally {
      await act(async () => view.root.unmount());
      view.browser.happyDOM.abort();
    }
  });
it('shows User defaults in Project scope', async () => {
  const view = await render(hookOwner('project', 'p'), ['user']);
  expect(view.container.textContent).toContain('Inherited: user');
  await act(async () => view.root.unmount());
  view.browser.happyDOM.abort();
});
it('shows the full effective chain in Agent scope', async () => {
  const view = await render(hookOwner('agent', 'a'), ['user', 'project']);
  expect(view.container.textContent).toContain('Inherited: user → project');
  await act(async () => view.root.unmount());
  view.browser.happyDOM.abort();
});
it('does not show inherited configuration in User scope', async () => {
  const view = await render(hookOwner('user', 'u'));
  expect(view.container.querySelector('[data-inherited-hook-scopes]')).toBeNull();
  await act(async () => view.root.unmount());
  view.browser.happyDOM.abort();
});
it('keeps User memory distinct from Project memory', () => expect(scopeContext('user')).toContain('separate from project memory'));
it('does not duplicate inherited Project definitions', () => expect(scopeContext('project')).toContain('never copy'));
it('identifies every surface by its owner scope', async () => {
  const view = await render(hookOwner('agent', 'a'));
  expect(view.container.querySelector('[data-hook-scope="agent"]')).not.toBeNull();
  await act(async () => view.root.unmount());
  view.browser.happyDOM.abort();
});
it('lists saved definitions under their named event lane', async () => {
  mutationInput = null;
  nextSavedDefinition = null;
  // A user-message definition and a tool-calling error (disabled).
  savedDefinitions = [
    {
      id: 'first',
      revision: 1,
      event: 'user_message_before',
      resolution: 'override',
      enabled: true,
      condition: null,
      actions: [],
    },
    {
      id: 'second',
      revision: 3,
      event: 'tool_calling_error',
      resolution: 'compose',
      enabled: false,
      condition: null,
      actions: [],
    },
  ];
  const view = await render(hookOwner('project', '00000000-0000-4000-8000-000000000020'), [], false);
  try {
    // Navigation is a single dropdown with one option per named event (15 total).
    const eventOptions = view.container.querySelectorAll('[data-hook-event-select] option[data-hook-event]');
    expect(eventOptions.length).toBeGreaterThanOrEqual(15);
    // Select tool_calling_error: its panel has a single lane holding the disabled definition.
    await act(async () => selectEvent(view.container, view.browser, 'tool_calling_error'));
    const panel = view.container.querySelector('[data-hook-event-panel="tool_calling_error"]')!;
    expect(panel).not.toBeNull();
    const errorLane = panel.querySelector('[data-hook-event="tool_calling_error"]')!;
    expect(errorLane).not.toBeNull();
    // Lane renders open — the disabled definition editor is present without a toggle.
    expect(errorLane.querySelector('[data-hook-definition-id="second"]')).not.toBeNull();
    // The editor no longer exposes a Hook event select in the locked scoped view.
    expect(errorLane.querySelector('[aria-label="Hook event"]')).toBeNull();
    await act(async () => [...errorLane.querySelectorAll('button')].find((button) => button.textContent === 'Save project Hook')!.click());
    expect(mutationInput).toMatchObject({ id: 'second', expectedRevision: 3 });
    // The user_message_before event holds the first definition.
    await act(async () => selectEvent(view.container, view.browser, 'user_message_before'));
    const userPanel = view.container.querySelector('[data-hook-event-panel="user_message_before"]')!;
    expect(userPanel.querySelector('[data-hook-definition-id="first"]')).not.toBeNull();
  } finally {
    savedDefinitions = [];
    await act(async () => view.root.unmount());
    view.browser.happyDOM.abort();
  }
});
it('keeps an unsaved Action draft when the Hook list returns a new array', async () => {
  savedDefinitions = [];
  const view = await render(hookOwner('project', '00000000-0000-4000-8000-000000000020'));
  try {
    expect(view.container.querySelectorAll('[data-action-kind="agent"]')).toHaveLength(1);
    const prompt = [...view.container.querySelectorAll<HTMLTextAreaElement>('textarea')].find((element) =>
      element.getAttribute('aria-label')?.endsWith(' prompt template'),
    )!;
    await act(async () => {
      prompt.value = 'Handle {{event.name}}';
      prompt.dispatchEvent(new view.browser.Event('input', { bubbles: true }));
    });
    expect(view.container.querySelectorAll('[data-action-kind="agent"]')).toHaveLength(1);
    const stillThere = [...view.container.querySelectorAll<HTMLTextAreaElement>('textarea')].find((element) =>
      element.getAttribute('aria-label')?.endsWith(' prompt template'),
    );
    expect(stillThere?.value).toBe('Handle {{event.name}}');
  } finally {
    savedDefinitions = [];
    await act(async () => view.root.unmount());
    view.browser.happyDOM.abort();
  }
});
it('clears the selected Hook and draft when the owner changes without unmounting', async () => {
  const firstOwner = hookOwner('project', '00000000-0000-4000-8000-000000000020');
  const secondOwner = hookOwner('project', '00000000-0000-4000-8000-000000000021');
  definitionsByOwner = {
    [`${firstOwner.type}:${firstOwner.id}`]: [
      {
        id: 'first-owner-hook',
        revision: 2,
        event: 'context_compression_before',
        resolution: 'compose',
        enabled: true,
        condition: null,
        actions: [
          {
            id: 'first-owner-action',
            enabled: true,
            order: 1,
            config: {
              id: 'first-owner-action',
              kind: 'transform',
              enabled: true,
              order: 1,
              condition: null,
              transform: { type: 'transform', id: 'compression' },
              config: {},
            },
            failurePolicy: { kind: 'stop' },
          },
        ],
      },
    ],
    [`${secondOwner.type}:${secondOwner.id}`]: [],
  };
  // Render in the context_compression_before event: the compression action needs no project agent.
  const view = await render(firstOwner, [], false, 'context_compression_before');
  try {
    expect(view.container.querySelector('[data-hook-definition-id]')?.getAttribute('data-hook-definition-id')).toBe('first-owner-hook');
    await act(async () => view.root.render(<ScopedHookConfiguration owner={secondOwner} />));
    await act(async () => selectEvent(view.container, view.browser, 'context_compression_before'));
    // The empty event auto-opens a fresh editor with no persisted definition id.
    expect(view.container.querySelector('[data-hook-definition-id]')?.getAttribute('data-hook-definition-id')).toBe('');
    expect(view.container.querySelector('[data-hook-event-panel="context_compression_before"]')).not.toBeNull();
    expect(view.container.textContent).not.toContain('first-owner-hook');
    // Choose the native compression action (reference seeded to "compression").
    const kindSelect = [...view.container.querySelectorAll<HTMLSelectElement>('select')].find(
      (element) => element.getAttribute('aria-label') === 'Action kind',
    )!;
    await act(async () => {
      kindSelect.value = 'compression';
      kindSelect.dispatchEvent(new view.browser.Event('change', { bubbles: true }));
    });
    await act(async () => [...view.container.querySelectorAll('button')].find((button) => button.textContent === 'Save project Hook')!.click());
    expect(mutationInput).toMatchObject({ draft: { owner: secondOwner } });
    expect(mutationInput).not.toHaveProperty('id');
  } finally {
    definitionsByOwner = null;
    await act(async () => view.root.unmount());
    view.browser.happyDOM.abort();
  }
});
it('maps Agent and script fields, conditions, order, IDs, and failure policy into persistence', () => {
  const agentId = '00000000-0000-4000-8000-000000000010';
  const scriptId = '00000000-0000-4000-8000-000000000040:cleanup';
  const actionId = '00000000-0000-4000-8000-000000000050';
  const scriptActionId = '00000000-0000-4000-8000-000000000051';
  const draft: HookDraft = {
    ...emptyHookDraft(),
    actions: [
      {
        id: actionId,
        kind: 'agent',
        enabled: false,
        order: 4,
        reference: agentId,
        input: '',
        promptTemplate: 'Handle {{event.name}}',
        timeoutMs: 2000,
        condition: JSON.stringify({ op: 'exists', path: 'tool.name' }),
        failurePolicy: 'stop',
        failurePolicyConfig: { maxAttempts: 3, delayMs: 50 },
      },
      {
        id: scriptActionId,
        kind: 'script',
        enabled: true,
        order: 5,
        reference: scriptId,
        input: '',
        scriptArgs: '["safe"]',
        timeoutMs: 3000,
        outputLimit: 64,
        failurePolicy: 'stop',
      },
    ],
  };
  const payload = toMutationDraft({ type: 'project', id: '00000000-0000-4000-8000-000000000020' }, draft);
  expect(payload.actions[0]).toEqual({
    config: {
      id: actionId,
      kind: 'agent',
      enabled: false,
      order: 4,
      condition: { op: 'exists', path: 'tool.name' },
      agent: { type: 'agent', id: agentId },
      inputTemplate: 'Handle {{event.name}}',
      timeoutMs: 2000,
    },
    // A new action without a stored policy uses its explicit policy.
    failurePolicy: { kind: 'stop' },
  });
  expect(payload.actions[1]).toEqual({
    config: {
      id: scriptActionId,
      kind: 'script',
      enabled: true,
      order: 5,
      condition: null,
      script: { type: 'script', id: scriptId },
      args: ['safe'],
      timeoutMs: 3000,
      outputLimit: 64,
    },
    failurePolicy: { kind: 'stop' },
  });
  expect(
    toMutationDraft(
      { type: 'project', id: '00000000-0000-4000-8000-000000000020' },
      {
        ...draft,
        actions: [
          {
            ...draft.actions[0],
            failurePolicy: 'stop',
            failurePolicyConfig: { kind: 'retry', maxAttempts: 3, delayMs: 50 },
          },
        ],
      },
    ).actions[0]?.failurePolicy,
  ).toEqual({ kind: 'retry', maxAttempts: 3, delayMs: 50 });
});
it('waits for persistence and reloads the saved Agent Action', async () => {
  savedDefinitions = [];
  mutationError = null;
  mutationInput = null;
  nextSavedDefinition = {
    id: '00000000-0000-4000-8000-000000000060',
    revision: 1,
    event: 'agent_message_after',
    resolution: 'override',
    enabled: true,
    condition: null,
    actions: [
      {
        id: '00000000-0000-4000-8000-000000000061',
        enabled: true,
        order: 1,
        config: {
          id: '00000000-0000-4000-8000-000000000061',
          kind: 'agent',
          enabled: true,
          order: 1,
          condition: null,
          agent: { type: 'agent', id: '00000000-0000-4000-8000-000000000010' },
          inputTemplate: 'saved prompt',
          timeoutMs: 1000,
        },
        failurePolicy: { kind: 'stop' },
      },
    ],
  };
  const view = await render(hookOwner('project', '00000000-0000-4000-8000-000000000020'), [], false, 'agent_message_after');
  try {
    await selectNewActionAgent(view);
    await act(async () => [...view.container.querySelectorAll('button')].find((button) => button.textContent === 'Save project Hook')!.click());
    expect(mutationInput).toMatchObject({
      draft: {
        owner: { type: 'project', id: '00000000-0000-4000-8000-000000000020' },
        actions: [{ config: { kind: 'agent', agent: { type: 'agent', id: '00000000-0000-4000-8000-000000000010' } } }],
      },
    });
    expect(view.container.querySelector('[aria-label="Saved Hook owner"]')?.textContent).toBe('project:00000000-0000-4000-8000-000000000020');
    await act(async () => view.root.render(<ScopedHookConfiguration owner={hookOwner('project', '00000000-0000-4000-8000-000000000020')} />));
    await act(async () => selectEvent(view.container, view.browser, 'agent_message_after'));
    expect((view.container.querySelector('[aria-label="00000000-0000-4000-8000-000000000061 prompt template"]') as HTMLTextAreaElement)?.value).toBe(
      'saved prompt',
    );
  } finally {
    await act(async () => view.root.unmount());
    view.browser.happyDOM.abort();
  }
});
it('shows a revision error without claiming success or losing the edited draft', async () => {
  savedDefinitions = [];
  nextSavedDefinition = null;
  mutationError = new Error('HOOK_REVISION_CONFLICT');
  const view = await render(hookOwner('project', '00000000-0000-4000-8000-000000000020'), [], false);
  try {
    await selectNewActionAgent(view);
    const prompt = [...view.container.querySelectorAll<HTMLTextAreaElement>('textarea')].find((element) =>
      element.getAttribute('aria-label')?.endsWith(' prompt template'),
    )!;
    await act(async () => {
      prompt.value = 'Handle {{event.name}}';
      prompt.dispatchEvent(new view.browser.Event('input', { bubbles: true }));
    });
    await act(async () => [...view.container.querySelectorAll('button')].find((button) => button.textContent === 'Save project Hook')!.click());
    expect(view.container.querySelector('[aria-label="Saved Hook owner"]')).toBeNull();
    const retained = [...view.container.querySelectorAll<HTMLTextAreaElement>('textarea')].find((element) =>
      element.getAttribute('aria-label')?.endsWith(' prompt template'),
    );
    expect(retained?.value).toBe('Handle {{event.name}}');
    expect(view.container.querySelector('[role="alert"]')?.textContent).toBeTruthy();
  } finally {
    await act(async () => view.root.unmount());
    view.browser.happyDOM.abort();
    mutationError = null;
  }
});
it('blocks save on server validation and shows its field diagnostic', async () => {
  savedDefinitions = [];
  mutationInput = null;
  validationDiagnostics = [{ path: 'actions.0.config.inputTemplate', code: 'HOOK_AGENT_PROMPT_VARIABLE_UNSUPPORTED' }];
  const view = await render(hookOwner('project', '00000000-0000-4000-8000-000000000020'), [], false);
  try {
    await selectNewActionAgent(view);
    await act(async () => [...view.container.querySelectorAll('button')].find((button) => button.textContent === 'Save project Hook')!.click());
    expect(mutationInput).toBeNull();
    expect(view.container.querySelector('[data-field="actions.0.config.inputTemplate"]')?.textContent).toBe('HOOK_AGENT_PROMPT_VARIABLE_UNSUPPORTED');
    expect(view.container.querySelector('[aria-label="Saved Hook owner"]')).toBeNull();
  } finally {
    await act(async () => view.root.unmount());
    view.browser.happyDOM.abort();
    validationDiagnostics = [];
  }
});
it('reloads saved script fields and sends them unchanged on update with the current revision', async () => {
  mutationError = null;
  nextSavedDefinition = null;
  const actionId = '00000000-0000-4000-8000-000000000071';
  const scriptId = '00000000-0000-4000-8000-000000000040:cleanup';
  savedDefinitions = [
    {
      id: '00000000-0000-4000-8000-000000000070',
      revision: 4,
      event: 'user_message_before',
      resolution: 'compose',
      enabled: true,
      condition: null,
      actions: [
        {
          id: actionId,
          enabled: true,
          order: 2,
          config: {
            id: actionId,
            kind: 'script',
            enabled: true,
            order: 2,
            condition: null,
            script: { type: 'script', id: scriptId },
            args: ['safe'],
            timeoutMs: 2500,
            outputLimit: 128,
          },
          failurePolicy: { kind: 'continue' },
        },
      ],
    },
  ];
  const view = await render(hookOwner('project', '00000000-0000-4000-8000-000000000020'), [], false);
  try {
    expect((view.container.querySelector(`[aria-label="${actionId} args"]`) as HTMLTextAreaElement).value).toBe('["safe"]');
    expect((view.container.querySelector(`[aria-label="${actionId} timeout"]`) as HTMLInputElement).value).toBe('2500');
    expect((view.container.querySelector(`[aria-label="${actionId} output limit"]`) as HTMLInputElement).value).toBe('128');
    await act(async () => [...view.container.querySelectorAll('button')].find((button) => button.textContent === 'Save project Hook')!.click());
    expect(mutationInput).toMatchObject({
      id: '00000000-0000-4000-8000-000000000070',
      expectedRevision: 4,
      draft: {
        actions: [
          {
            config: {
              id: actionId,
              script: { type: 'script', id: scriptId },
              args: ['safe'],
              timeoutMs: 2500,
              outputLimit: 128,
            },
          },
        ],
      },
    });
  } finally {
    await act(async () => view.root.unmount());
    view.browser.happyDOM.abort();
    savedDefinitions = [];
  }
});

it('shows a Hook query failure instead of remaining in a loading state', async () => {
  queryError = new Error('Output validation failed');
  const view = await render(hookOwner('project', '00000000-0000-4000-8000-000000000020'), [], false);
  try {
    expect(view.container.querySelector('[role="alert"]')?.textContent).toBe('Output validation failed');
    expect(view.container.textContent).not.toContain('Loading Hook definitions');
  } finally {
    queryError = null;
    await act(async () => view.root.unmount());
    view.browser.happyDOM.abort();
  }
});

it('shows Select an Agent at the action field without saving or losing the prompt', async () => {
  savedDefinitions = [];
  mutationInput = null;
  mutationError = null;
  validationDiagnostics = [];
  const view = await render(hookOwner('project', '00000000-0000-4000-8000-000000000020'), [], false);
  try {
    const prompt = [...view.container.querySelectorAll<HTMLTextAreaElement>('textarea')].find((element) =>
      element.getAttribute('aria-label')?.endsWith(' prompt template'),
    )!;
    await act(async () => {
      prompt.value = 'Keep this draft {{event.name}}';
      prompt.dispatchEvent(new view.browser.Event('input', { bubbles: true }));
    });
    await act(async () => [...view.container.querySelectorAll('button')].find((button) => button.textContent === 'Save project Hook')!.click());
    expect(mutationInput).toBeNull();
    expect(view.container.querySelector('[data-field="actions.0.agent.id"]')?.textContent).toBe('Select an Agent');
    expect(view.container.textContent).not.toContain('invalid_format');
    expect(view.container.textContent).not.toContain('"code"');
    expect(prompt.value).toBe('Keep this draft {{event.name}}');
    expect(view.container.querySelector('[aria-label="Saved Hook owner"]')).toBeNull();
  } finally {
    await act(async () => view.root.unmount());
    view.browser.happyDOM.abort();
  }
});

it('roundtrips saved disabled guarded actions and every stored failure policy without resetting definition order', () => {
  const id = '00000000-0000-4000-8000-000000000099';
  const owner = hookOwner('project', '00000000-0000-4000-8000-000000000020');
  for (const failurePolicy of [{ kind: 'continue' }, { kind: 'stop' }, { kind: 'retry', maxAttempts: 3, delayMs: 50 }, { kind: 'fallback', actionId: id }]) {
    const config = {
      id,
      kind: 'agent',
      enabled: false,
      order: 17,
      condition: { op: 'eq', path: 'tool.name', value: 'run_shell' },
      agent: { type: 'agent', id },
      inputTemplate: 'Original',
      timeoutMs: 3000,
    };
    const saved = {
      id,
      revision: 7,
      event: 'tool_calling_after',
      resolution: 'compose',
      enabled: true,
      order: 42,
      condition: null,
      actions: [{ id, enabled: false, order: 17, config, failurePolicy }],
    };
    const draft = fromSavedDefinition(saved as any);
    draft.actions[0]!.promptTemplate = 'Changed prompt';
    const result = toMutationDraft(owner, draft);
    expect(result.order).toBe(42);
    expect(result.actions[0]).toEqual({ config: { ...config, inputTemplate: 'Changed prompt' }, failurePolicy });
  }
});

it('offers owned copy for legacy local hooks without a project hooks page', async () => {
  queryError = new Error('HOOK_OWNER_LEGACY_UNVERIFIED');
  const view = await render(hookOwner('project', 'legacy-id'), [], false);
  try {
    const button = view.container.querySelector<HTMLButtonElement>('[data-project-clone]')!;
    expect(button).toBeDefined();
    await act(async () => button.click());
    // Project-level Hooks no longer have a management page; the copy is opened per Agent.
    expect(view.container.querySelector('a[href*="harness/settings/hooks"]')).toBeNull();
  } finally {
    queryError = null;
    await act(async () => view.root.unmount());
    view.browser.happyDOM.abort();
  }
});
