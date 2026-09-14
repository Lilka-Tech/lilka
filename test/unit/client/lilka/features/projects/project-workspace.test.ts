import { describe, expect, it } from 'bun:test';
import { projectWorkspaceHeading } from '@/client/lilka/features/projects/projectWorkspacePresentation';
import {
  projectWorkspacePath,
  readLastActiveProjectId,
  readProjectLastTab,
  resolveProjectsNavTarget,
  writeLastActiveProjectId,
  writeProjectLastTab,
} from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { filterLinkedEntities } from '@/client/lilka/features/projects/types';

describe('project workspace storage', () => {
  it('builds stable project workspace paths', () => {
    expect(projectWorkspacePath('project-1', 'work')).toBe('/projects/project-1/work');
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
      writeProjectLastTab('project-a', 'work');
      expect(readProjectLastTab('project-a')).toBe('work');
      writeProjectLastTab('project-b', 'harness');
      expect(readProjectLastTab('project-b')).toBe('harness');
      writeLastActiveProjectId('project-a');
      expect(readLastActiveProjectId()).toBe('project-a');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: original });
    }
  });

  it('migrates legacy stored tabs to work', () => {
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
      store.set('lilka:project:project-a:lastTab', 'broker');
      expect(readProjectLastTab('project-a')).toBe('work');
      store.set('lilka:project:project-a:lastTab', 'code');
      expect(readProjectLastTab('project-a')).toBe('work');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: original });
    }
  });

  it('resolves projects navigation without leaving an open workspace', () => {
    expect(resolveProjectsNavTarget('/projects/project-1/harness')).toBe('/projects/project-1/harness');
    expect(resolveProjectsNavTarget('/projects')).toBe('/projects');
    expect(resolveProjectsNavTarget('/console')).toBe('/projects');
  });

  it('returns the last active project when leaving global surfaces', () => {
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
      writeLastActiveProjectId('project-z');
      writeProjectLastTab('project-z', 'harness');
      expect(resolveProjectsNavTarget('/workshop/agents')).toBe('/projects/project-z/harness');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: original });
    }
  });
});

describe('project workspace presentation', () => {
  it('builds stable project headings', () => {
    expect(projectWorkspaceHeading('harness')).toBe('Harness · Project');
    expect(projectWorkspaceHeading('work')).toBe('Work · Project');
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
