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
      querySkills: {
        useQuery: (input: unknown) => {
          skillQuery = input;
          return { data: skills };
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
  ConsoleCatalogGrid: ({ items }: any) => (
    <ul>
      {items.map((item: any) => (
        <li key={item.id}>{item.name}</li>
      ))}
    </ul>
  ),
}));
it('lists skills globally with system and downloads as groups and moves downloads into custom groups without duplicates', async () => {
  const browser = new Window();
  Object.assign(globalThis, { window: browser, document: browser.document, navigator: browser.navigator, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const { SkillsLayout } = await import('@/client/lilka/features/console/views/SkillsView/SkillsLayout');
  const container = document.createElement('div');
  const root = createRoot(container);
  const click = async (label: string) => {
    const b = [...container.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(label));
    expect(b).toBeDefined();
    await act(async () => b!.click());
  };
  try {
    await act(async () => root.render(<SkillsLayout />));
    expect(skillQuery).toEqual({});
    expect(container.querySelector('nav')?.textContent).toBe('BibliotecaGrupos');
    await click('Grupos');
    await click('Sistema');
    expect(container.querySelector('ul')?.textContent).toBe('System skill');
    await click('Baixadas');
    expect(container.querySelector('ul')?.textContent).toBe('Downloaded skill');
    skills = skills.map((skill) => (skill.id === 'd' ? { ...skill, groupId: 'c', group: { id: 'c', name: 'Custom group' } } : skill));
    await act(async () => root.render(<SkillsLayout />));
    expect(container.querySelector('ul')?.textContent).toBe('');
    await click('Custom group');
    expect(container.querySelector('ul')?.textContent).toBe('Downloaded skill');
    await click('Biblioteca');
    expect([...container.querySelectorAll('li')].filter((item) => item.textContent === 'Downloaded skill')).toHaveLength(1);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
