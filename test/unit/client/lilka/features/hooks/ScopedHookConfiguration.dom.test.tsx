import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

mock.module('@/client/lilka/service', () => ({
  trpc: {
    hookConfigurationRouter: {
      listHooks: { useQuery: () => ({ data: [], refetch: async () => {} }) },
      createHook: { useMutation: () => ({ mutate: () => {} }) },
    },
  },
}));

import { type HookOwner, hookOwner, ScopedHookConfiguration, scopeContext } from '@/client/lilka/features/hooks';

async function render(owner: HookOwner, inheritedScopes: Array<'user' | 'project' | 'agent'> = []) {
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
  await act(async () => root.render(<ScopedHookConfiguration owner={owner} inheritedScopes={inheritedScopes} onPersist={(value) => saved.push(value)} />));
  return { container, saved, browser, root };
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
