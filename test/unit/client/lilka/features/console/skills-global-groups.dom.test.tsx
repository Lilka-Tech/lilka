import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

let skills: any[] = [
  { id: 's', name: 'System skill', description: '', installationOrigin: 'system', groupId: null },
  { id: 'd', name: 'Downloaded skill', description: '', installationOrigin: 'downloaded', groupId: null },
];
let skillQuery: unknown;
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ skillGroupRouter: { querySkillGroups: { invalidate: async () => {} } } }),
    skillRouter: {
      querySkillCatalog: {
        useQuery: (input: unknown) => {
          skillQuery = input;
          return { data: { items: skills, nextCursor: null } };
        },
      },
    },
    skillGroupRouter: { querySkillGroups: { useQuery: () => ({ data: [{ id: 'c', name: 'Custom group' }] }) }, createSkillGroup: { useMutation: () => ({}) } },
  },
}));
mock.module('@/client/lilka/features/console/views/SkillsView/SkillEditorPanel', () => ({ SkillEditorPanel: () => null }));
mock.module('@/client/lilka/components/shells/ContextNav', () => ({
  ContextNav: ({ items, onSelect }: any) => (
    <nav>
      {items.map((item: any) => (
        <button type="button" key={item.id} onClick={() => onSelect(item.id)}>
          {item.label}
        </button>
      ))}
    </nav>
  ),
}));
mock.module('@/client/lilka/components/shells/WorkspaceShell', () => ({ WorkspaceShell: ({ children }: any) => <div>{children}</div> }));
mock.module('@/client/lilka/components/shells/ContentShell', () => ({ ContentShell: ({ children }: any) => <div>{children}</div> }));
mock.module('@/client/lilka/features/console/components/ConsoleCatalogGrid', () => ({
  ConsoleBackButton: () => null,
  ConsoleCatalogGrid: ({ sections }: any) => (
    <ul>
      {sections.flatMap((section: any) => [
        <li key={`section:${section.title}`}>{section.title}</li>,
        ...section.items.map((item: any) => <li key={item.id}>{item.name}</li>),
      ])}
    </ul>
  ),
}));
it('lists skills globally by group and moves downloads into custom groups without duplicates', async () => {
  const browser = new Window();
  Object.assign(globalThis, { window: browser, document: browser.document, navigator: browser.navigator, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const { SkillsLayout } = await import('@/client/lilka/features/console/views/SkillsView/SkillsLayout');
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<SkillsLayout />));
    expect(skillQuery).toEqual({ cursor: null, limit: 100, search: undefined });
    expect(container.querySelector('ul')?.textContent).toContain('System skill');
    expect(container.querySelector('ul')?.textContent).toContain('Downloaded skill');
    expect(container.querySelector('ul')?.textContent).toContain('Custom group · 0');
    skills = skills.map((skill) => (skill.id === 'd' ? { ...skill, groupId: 'c', group: { id: 'c', name: 'Custom group' } } : skill));
    await act(async () => root.render(<SkillsLayout />));
    expect(container.querySelector('ul')?.textContent).toContain('Custom group · 1Downloaded skill');
    expect([...container.querySelectorAll('li')].filter((item) => item.textContent === 'Downloaded skill')).toHaveLength(1);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
