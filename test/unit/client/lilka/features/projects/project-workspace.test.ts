import { describe, expect, it } from 'bun:test';
import { projectWorkspacePath, readProjectLastTab, writeProjectLastTab } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { filterLinkedEntities } from '@/client/lilka/features/projects/types';

describe('project workspace storage', () => {
  it('builds stable project workspace paths', () => {
    expect(projectWorkspacePath('project-1', 'chat')).toBe('/projects/project-1/chat');
    expect(projectWorkspacePath('project-1', 'harness')).toBe('/projects/project-1/harness');
  });

  it('persists and reads last tab per project', () => {
    const store = new Map<string, string>();
    const original = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
    });

    try {
      writeProjectLastTab('project-a', 'code');
      expect(readProjectLastTab('project-a')).toBe('code');
      writeProjectLastTab('project-b', 'cowork');
      expect(readProjectLastTab('project-b')).toBe('cowork');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: original });
    }
  });
});

describe('filterLinkedEntities', () => {
  it('returns only entities whose ids are linked', () => {
    const entities = [
      { id: 'a', name: 'Agent A' },
      { id: 'b', name: 'Agent B' },
      { id: 'c', name: 'Agent C' },
    ];
    expect(filterLinkedEntities(entities, ['b', 'c']).map((item) => item.id)).toEqual(['b', 'c']);
    expect(filterLinkedEntities(entities, [])).toEqual([]);
  });
});
