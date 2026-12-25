import { afterEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const browser = new Window();
Object.assign(globalThis, { window: browser, document: browser.document, navigator: browser.navigator, IS_REACT_ACT_ENVIRONMENT: true });
const actions: string[] = [];
const queries: Array<{ parent: string; enabled: boolean }> = [];
let tree: Record<string, Array<{ id: string; title: string }>> | null = null;
mock.module('@/client/lilka/features/projects/views/workAuxiliaryNavigation', () => ({ useOpenWorkPanel: () => (view: string) => actions.push(view) }));
mock.module('@/client/lilka/features/chat/sideChatTargets', () => ({
  openSideChat: async (parent: string, child: string) => {
    actions.push(`${parent}:${child}`);
  },
  requestNewSideChat: async (parent: string) => {
    actions.push(`create:${parent}`);
    return 'new-child';
  },
}));
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      conversationRouter: {
        querySideChildren: {
          invalidate: async () => {
            actions.push('invalidate');
          },
        },
      },
    }),
    conversationRouter: {
      querySideChildren: {
        useQuery: (input: { parentConversationId: string }, options: { enabled: boolean }) => {
          queries.push({ parent: input.parentConversationId, enabled: options.enabled });
          return {
            data: tree
              ? (tree[input.parentConversationId] ?? [])
              : [{ id: `${input.parentConversationId}-child`, title: `Child of ${input.parentConversationId}` }],
            isLoading: false,
          };
        },
      },
    },
  },
}));
const { createRoot } = await import('react-dom/client');
const { ThreadAccessPanel } = await import('@/client/lilka/features/projects/views/ThreadAccessPanel');
const container = document.createElement('div');
document.body.appendChild(container);
const root = createRoot(container);
afterEach(async () => {
  await act(async () => root.render(null));
  actions.length = 0;
  queries.length = 0;
  tree = null;
});
it('loads children on disclosure and keeps each thread independently collapsed', async () => {
  await act(async () =>
    root.render(
      <>
        <ThreadAccessPanel conversationId="one" onSelectParent={() => actions.push('select:one')} />
        <ThreadAccessPanel conversationId="two" onSelectParent={() => actions.push('select:two')} />
      </>,
    ),
  );
  expect(queries.every((query) => !query.enabled)).toBe(true);
  expect(container.textContent).not.toContain('Child');
  await act(async () => container.querySelector<HTMLButtonElement>('button')!.click());
  expect(container.textContent).toContain('Child of one');
  expect(container.textContent).not.toContain('Child of two');
  const child = [...container.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent === 'Child of one')!;
  expect(child.getAttribute('data-child-status')).toBe('done');
  await act(async () => child.click());
  expect(actions).toEqual(['select:one', 'subagents', 'one:one-child']);
  await act(async () => container.querySelector<HTMLButtonElement>('button')!.click());
  expect(container.textContent).not.toContain('Child');
});
it('creates under the disclosed parent and refreshes its children', async () => {
  await act(async () => root.render(<ThreadAccessPanel conversationId="two" onSelectParent={() => actions.push('select:two')} />));
  await act(async () => container.querySelector<HTMLButtonElement>('button')!.click());
  const create = [...container.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('New side chat'))!;
  await act(async () => create.click());
  expect(actions).toEqual(['select:two', 'subagents', 'create:two', 'invalidate']);
});

it('discloses existing team descendants and selects the direct owner before opening a grandchild without creating chats', async () => {
  tree = {
    root: [{ id: 'leader', title: 'Contract review coordinator' }],
    leader: [
      { id: 'worker', title: 'Contract specialist' },
      { id: 'worker', title: 'Contract specialist' },
      { id: 'root', title: 'Cycle to root' },
    ],
  };
  await act(async () => root.render(<ThreadAccessPanel conversationId="root" onSelectConversation={(id) => actions.push(`select:${id}`)} />));
  await act(async () => container.querySelector<HTMLButtonElement>('button')!.click());
  expect(container.textContent).toContain('Contract review coordinator');
  expect(container.textContent).not.toContain('Contract specialist');
  const expandLeader = container.querySelector<HTMLButtonElement>('[data-thread-conversation="leader"] button[aria-expanded]')!;
  await act(async () => expandLeader.click());
  expect(container.querySelectorAll('[data-thread-conversation="worker"]')).toHaveLength(1);
  expect(container.textContent).not.toContain('Cycle to root');
  expect(actions).toEqual([]);
  expect([...container.querySelectorAll('button')].filter((button) => button.textContent?.includes('New side chat'))).toHaveLength(1);
  const worker = container.querySelector<HTMLButtonElement>('[data-thread-conversation="worker"] button[title="Contract specialist"]')!;
  await act(async () => worker.click());
  expect(actions).toEqual(['select:leader', 'subagents', 'leader:worker']);
  expect(actions.some((action) => action.startsWith('create:'))).toBe(false);
});

it('bounds recursive discovery and never queries beyond the visible depth limit', async () => {
  tree = Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`node-${index}`, [{ id: `node-${index + 1}`, title: `Node ${index + 1}` }]]));
  await act(async () => root.render(<ThreadAccessPanel conversationId="node-0" onSelectConversation={(id) => actions.push(`select:${id}`)} />));
  for (let step = 0; step < 15; step++) {
    const toggle = [...container.querySelectorAll<HTMLButtonElement>('button[aria-expanded="false"]')].at(-1);
    if (!toggle) break;
    await act(async () => toggle.click());
  }
  expect(container.querySelector('[data-thread-conversation="node-8"]')).not.toBeNull();
  expect(container.querySelector('[data-thread-conversation="node-9"]')).toBeNull();
  expect(queries.some((query) => query.parent === 'node-8' && query.enabled)).toBe(false);
  expect(actions).toEqual([]);
});
