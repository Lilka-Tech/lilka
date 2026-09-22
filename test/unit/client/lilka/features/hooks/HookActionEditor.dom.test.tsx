import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { emptyHookDraft, HookActionEditor, type HookDraft, orderHookActions, redactProtectedEditorValue } from '@/client/lilka/features/hooks';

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

it('edits boundary and phase', async () => {
  let value!: HookDraft;
  await render(
    async (_c, change) => {
      await change('Hook boundary', 'tool');
      await change('Hook phase', 'after');
      expect(value.boundary).toBe('tool');
      expect(value.phase).toBe('after');
    },
    {
      onChange: (draft) => {
        value = draft;
      },
    },
  );
});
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
    async (_c, change) => {
      await change('Hook enabled', false);
      expect(value.enabled).toBe(false);
    },
    {
      onChange: (draft) => {
        value = draft;
      },
    },
  );
});
it('retains an invalid condition draft', async () => {
  let value!: HookDraft;
  await render(
    async (_c, change) => {
      await change('Hook condition', '{invalid');
      expect(value.condition).toBe('{invalid');
    },
    {
      onChange: (draft) => {
        value = draft;
      },
    },
  );
});
it('renders field diagnostics', async () =>
  render(async (container) => expect(container.querySelector('[role="alert"]')?.textContent).toBe('Invalid condition'), {
    diagnostics: { condition: 'Invalid condition' },
  }));
for (const kind of ['agent', 'command', 'script', 'tool', 'mcp', 'retrieval', 'transform'] as const) {
  it(`adds ${kind} Action`, async () => {
    let value!: HookDraft;
    await render(
      async (container, change, click) => {
        await change('New Action kind', kind);
        await click('Add Action');
        expect(value.actions[0].kind).toBe(kind);
        expect(container.querySelector(`[data-action-kind="${kind}"]`)).not.toBeNull();
      },
      {
        onChange: (draft) => {
          value = draft;
        },
      },
    );
  });
}
it('orders Actions deterministically by order then id', () =>
  expect(
    orderHookActions([
      { id: 'b', kind: 'tool', enabled: true, order: 1, reference: '', input: '', failurePolicy: 'stop' },
      { id: 'a', kind: 'agent', enabled: true, order: 1, reference: '', input: '', failurePolicy: 'stop' },
    ]).map(({ id }) => id),
  ).toEqual(['a', 'b']));
it('edits Action reference and failure policy', async () => {
  let value!: HookDraft;
  const initial = {
    ...emptyHookDraft(),
    actions: [{ id: 'draft-1', kind: 'tool' as const, enabled: true, order: 1, reference: '', input: '', failurePolicy: 'stop' as const }],
  };
  await render(
    async (_c, change) => {
      await change('draft-1 reference', 'tool.read');
      await change('draft-1 failure policy', 'retry');
      expect(value.actions[0]).toMatchObject({ reference: 'tool.read', failurePolicy: 'retry' });
    },
    {
      initial,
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
