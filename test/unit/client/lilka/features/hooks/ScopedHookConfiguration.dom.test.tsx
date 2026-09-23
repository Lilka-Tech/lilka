import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

let savedDefinitions: Array<Record<string, unknown>> = [];
let definitionsByOwner: Record<string, Array<Record<string, unknown>>> | null = null;
let mutationError: Error | null = null;
let mutationInput: Record<string, unknown> | null = null;
let nextSavedDefinition: Record<string, unknown> | null = null;
let previewData: Record<string, unknown> | undefined;
let validationDiagnostics: Array<{ path: string; code: string }> = [];

mock.module('@/client/lilka/service', () => ({
  trpc: {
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
            data: [...definitions()],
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
  type HookDraft,
  type HookOwner,
  hookOwner,
  ScopedHookConfiguration,
  scopeContext,
  toMutationDraft,
} from '@/client/lilka/features/hooks';

async function render(owner: HookOwner, inheritedScopes: Array<'user' | 'project' | 'agent'> = [], usePersist = true) {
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
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-hook-boundary="run"] [data-hook-phase="before"] .lk-scoped-hooks__phase-toggle')!.click(),
  );
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>('[data-hook-boundary="run"] [data-hook-phase="before"] button')]
      .find((button) => button.textContent?.includes('Configurar ação neste momento') || button.textContent?.includes('Adicionar outra ação neste momento'))!
      .click(),
  );
  return { container, saved, browser, root };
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
it('shows each lifecycle event directly and edits its own rule', async () => {
  mutationInput = null;
  nextSavedDefinition = null;
  savedDefinitions = [
    {
      id: 'first',
      revision: 1,
      boundary: 'run',
      phase: 'before',
      resolution: 'override',
      enabled: true,
      condition: null,
      actions: [],
    },
    {
      id: 'second',
      revision: 3,
      boundary: 'tool',
      phase: 'after',
      resolution: 'compose',
      enabled: false,
      condition: null,
      actions: [],
    },
  ];
  const view = await render(hookOwner('project', '00000000-0000-4000-8000-000000000020'), [], false);
  try {
    expect(view.container.querySelectorAll('.lk-scoped-hooks__event-list button')).toHaveLength(5);
    expect(view.container.querySelectorAll('[data-hook-boundary]')).toHaveLength(1);
    expect(view.container.querySelector('[data-hook-boundary="context"] [data-hook-phase="cancel"]')).toBeNull();
    await act(async () => view.container.querySelector<HTMLButtonElement>('.lk-scoped-hooks__event-list button:nth-child(5)')!.click());
    expect(view.container.querySelector('[data-hook-boundary="tool"] [data-hook-phase="after"]')?.textContent).toContain('1 desativada(s)');
    await act(async () =>
      view.container.querySelector<HTMLButtonElement>('[data-hook-boundary="tool"] [data-hook-phase="after"] .lk-scoped-hooks__phase-toggle')!.click(),
    );
    const lane = view.container.querySelector('[data-hook-boundary="tool"] [data-hook-phase="after"]')!;
    expect(lane.querySelector('[data-hook-definition-id="second"]')).not.toBeNull();
    expect(lane.querySelector('[aria-label="Hook boundary"]')).toBeNull();
    await act(async () => [...lane.querySelectorAll('button')].find((button) => button.textContent === 'Save project Hook')!.click());
    expect(mutationInput).toMatchObject({ id: 'second', expectedRevision: 3 });
    await act(async () => view.container.querySelector<HTMLButtonElement>('.lk-scoped-hooks__event-list button:first-child')!.click());
    await act(async () =>
      view.container.querySelector<HTMLButtonElement>('[data-hook-boundary="run"] [data-hook-phase="before"] .lk-scoped-hooks__phase-toggle')!.click(),
    );
    expect(view.container.querySelector('[data-hook-boundary="run"] [data-hook-phase="before"] [data-hook-definition-id="first"]')).not.toBeNull();
  } finally {
    savedDefinitions = [];
    await act(async () => view.root.unmount());
    view.browser.happyDOM.abort();
  }
});
it('keeps an unsaved Action draft when the Hook list returns a new array', async () => {
  savedDefinitions = [
    {
      id: 'stable',
      revision: 2,
      boundary: 'run',
      phase: 'before',
      resolution: 'compose',
      enabled: true,
      condition: null,
      actions: [],
    },
  ];
  const view = await render(hookOwner('project', '00000000-0000-4000-8000-000000000020'));
  try {
    expect(view.container.querySelectorAll('[data-action-kind="agent"]')).toHaveLength(1);
    const condition = view.container.querySelector<HTMLTextAreaElement>('[aria-label="Hook condition"]')!;
    await act(async () => {
      condition.value = '{"op":"exists","path":"tool.name"}';
      condition.dispatchEvent(new view.browser.Event('input', { bubbles: true }));
    });
    expect(view.container.querySelectorAll('[data-action-kind="agent"]')).toHaveLength(1);
    expect(view.container.querySelector<HTMLTextAreaElement>('[aria-label="Hook condition"]')?.value).toBe('{"op":"exists","path":"tool.name"}');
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
        boundary: 'run',
        phase: 'before',
        resolution: 'compose',
        enabled: true,
        condition: null,
        actions: [],
      },
    ],
    [`${secondOwner.type}:${secondOwner.id}`]: [],
  };
  const view = await render(firstOwner, [], false);
  try {
    expect(view.container.querySelector('[data-hook-definition-id]')?.getAttribute('data-hook-definition-id')).toBe('first-owner-hook');
    await act(async () => view.root.render(<ScopedHookConfiguration owner={secondOwner} />));
    await act(async () =>
      view.container.querySelector<HTMLButtonElement>('[data-hook-boundary="run"] [data-hook-phase="before"] .lk-scoped-hooks__phase-toggle')!.click(),
    );
    await act(async () =>
      view.container
        .querySelector<HTMLButtonElement>('[data-hook-boundary="run"] [data-hook-phase="before"] .lk-scoped-hooks__phase-content > button')!
        .click(),
    );
    expect(view.container.querySelector('[data-hook-definition-id]')?.getAttribute('data-hook-definition-id')).toBe('');
    expect(view.container.querySelector('[data-hook-boundary="run"] [data-hook-phase="before"]')).not.toBeNull();
    expect(view.container.textContent).not.toContain('first-owner-hook');
    await selectNewActionAgent(view);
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
        promptTemplate: 'Handle {{event.phase}}',
        timeoutMs: 2000,
        condition: JSON.stringify({ op: 'exists', path: 'tool.name' }),
        failurePolicy: 'retry',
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
      inputTemplate: 'Handle {{event.phase}}',
      timeoutMs: 2000,
    },
    failurePolicy: { kind: 'retry', maxAttempts: 3, delayMs: 50 },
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
  ).toEqual({ kind: 'stop' });
});
it('waits for persistence and reloads the saved Agent Action', async () => {
  savedDefinitions = [];
  mutationError = null;
  mutationInput = null;
  nextSavedDefinition = {
    id: '00000000-0000-4000-8000-000000000060',
    revision: 1,
    boundary: 'run',
    phase: 'before',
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
  const view = await render(hookOwner('project', '00000000-0000-4000-8000-000000000020'), [], false);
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
    const condition = view.container.querySelector('[aria-label="Hook condition"]') as HTMLTextAreaElement;
    await act(async () => {
      condition.value = '{"op":"exists","path":"tool.name"}';
      condition.dispatchEvent(new view.browser.Event('input', { bubbles: true }));
    });
    await act(async () => [...view.container.querySelectorAll('button')].find((button) => button.textContent === 'Save project Hook')!.click());
    expect(view.container.querySelector('[aria-label="Saved Hook owner"]')).toBeNull();
    expect(condition.value).toBe('{"op":"exists","path":"tool.name"}');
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
  validationDiagnostics = [{ path: 'condition', code: 'HOOK_CONDITION_INVALID' }];
  const view = await render(hookOwner('project', '00000000-0000-4000-8000-000000000020'), [], false);
  try {
    await selectNewActionAgent(view);
    await act(async () => [...view.container.querySelectorAll('button')].find((button) => button.textContent === 'Save project Hook')!.click());
    expect(mutationInput).toBeNull();
    expect(view.container.querySelector('[data-field="condition"]')?.textContent).toBe('HOOK_CONDITION_INVALID');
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
      boundary: 'run',
      phase: 'before',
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
it('shows mixed plan provenance and disabled override reason without exposing Action config', async () => {
  previewData = {
    resolution: { mode: 'override', winnerId: 'agent-hook', disabled: true },
    definitions: [
      {
        id: 'user-compose',
        ownerType: 'user',
        order: 1,
        actions: [{ id: 'safe-action', config: { token: 'private-token' } }],
      },
    ],
  };
  const view = await render(hookOwner('user', '00000000-0000-4000-8000-000000000030'), [], false);
  try {
    await selectNewActionAgent(view);
    await act(async () => [...view.container.querySelectorAll('button')].find((button) => button.textContent === 'Simular plano efetivo')!.click());
    const preview = view.container.querySelector('[aria-label="Effective Hook plan"]');
    expect(preview?.textContent).toContain('substituição mais específica está desativada');
    expect(preview?.textContent).toContain('Usuário');
    expect(preview?.textContent).not.toContain('private-token');
  } finally {
    await act(async () => view.root.unmount());
    view.browser.happyDOM.abort();
    previewData = undefined;
  }
});
it('explains persisted ID ordering for equal-order definitions in the effective plan', async () => {
  previewData = {
    resolution: { mode: 'compose', winnerId: null, disabled: false },
    definitions: [
      { id: 'a-hook', ownerType: 'user', order: 2, actions: [] },
      { id: 'b-hook', ownerType: 'user', order: 2, actions: [] },
    ],
  };
  const view = await render(hookOwner('user', '00000000-0000-4000-8000-000000000030'), [], false);
  try {
    await selectNewActionAgent(view);
    await act(async () => [...view.container.querySelectorAll('button')].find((button) => button.textContent === 'Simular plano efetivo')!.click());
    const rows = view.container.querySelectorAll('[aria-label="Effective Hook plan"] li');
    expect(rows[0]?.textContent).not.toContain('desempate estável');
    expect(rows[1]?.textContent).toContain('desempate estável');
  } finally {
    await act(async () => view.root.unmount());
    view.browser.happyDOM.abort();
    previewData = undefined;
  }
});
