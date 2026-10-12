import { afterEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
const browser = new Window();
Object.assign(globalThis, { window: browser, document: browser.document, navigator: browser.navigator, IS_REACT_ACT_ENVIRONMENT: true });
const actions: string[] = [];
const queries: Array<{ parent: string; enabled: boolean }> = [];
mock.module('@/client/lilka/features/projects/views/workAuxiliaryNavigation', () => ({ useOpenWorkPanel: () => (view: string) => actions.push(view) }));
mock.module('@/client/lilka/features/chat/sideChatTargets', () => ({ openSideChat: async (parent: string, child: string) => { actions.push(`${parent}:${child}`); }, requestNewSideChat: async (parent: string) => { actions.push(`create:${parent}`); return 'new-child'; } }));
mock.module('@/client/lilka/service', () => ({ trpc: {
 useUtils: () => ({ conversationRouter: { querySideChildren: { invalidate: async () => { actions.push('invalidate'); } } } }),
 conversationRouter: { querySideChildren: { useQuery: (input: { parentConversationId: string }, options: { enabled: boolean }) => {
 queries.push({ parent: input.parentConversationId, enabled: options.enabled });
 return { data: [{ id: `${input.parentConversationId}-child`, title: `Child of ${input.parentConversationId}` }], isLoading: false };
 } } },
} }));
const { createRoot } = await import('react-dom/client');
const { ThreadAccessPanel } = await import('@/client/lilka/features/projects/views/ThreadAccessPanel');
const container = document.createElement('div'); document.body.appendChild(container);
const root = createRoot(container);
afterEach(async () => { await act(async () => root.render(null)); actions.length = 0; queries.length = 0; });
it('loads children on disclosure and keeps each thread independently collapsed', async () => {
 await act(async () => root.render(<><ThreadAccessPanel conversationId="one" onSelectParent={() => actions.push('select:one')} /><ThreadAccessPanel conversationId="two" onSelectParent={() => actions.push('select:two')} /></>));
 expect(queries.every((query) => !query.enabled)).toBe(true);
 expect(container.textContent).not.toContain('Child');
 await act(async () => container.querySelector<HTMLButtonElement>('button')!.click());
 expect(container.textContent).toContain('Child of one');
 expect(container.textContent).not.toContain('Child of two');
 const child = [...container.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent === 'Child of one')!;
 await act(async () => child.click());
 expect(actions).toEqual(['select:one', 'sidechats', 'one:one-child']);
 await act(async () => container.querySelector<HTMLButtonElement>('button')!.click());
 expect(container.textContent).not.toContain('Child');
});
it('creates under the disclosed parent and refreshes its children', async () => {
 await act(async () => root.render(<ThreadAccessPanel conversationId="two" onSelectParent={() => actions.push('select:two')} />));
 await act(async () => container.querySelector<HTMLButtonElement>('button')!.click());
 const create = [...container.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('New side chat'))!;
 await act(async () => create.click());
 expect(actions).toEqual(['select:two', 'sidechats', 'create:two', 'invalidate']);
});
