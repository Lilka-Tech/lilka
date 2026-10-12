import { afterEach, describe, expect, it } from 'bun:test';
import { BACKGROUND_RENDERERS } from '@/client/lilka/features/appearance/backgrounds/BackgroundCanvas';
import { normalizeActiveBackground } from '@/client/lilka/features/appearance/backgrounds/BackgroundContext';
import { resolveBackgroundActivity } from '@/client/lilka/features/appearance/backgrounds/resolveBackgroundActivity';
import {
  ACTIVE_BACKGROUND_STORAGE_KEY,
  BACKGROUNDS_MIGRATION_KEY,
  BACKGROUNDS_STORAGE_KEY,
  migrateLegacyBackgrounds,
} from '@/client/lilka/features/console/views/AppearanceView/BackgroundManager';

const originalLocalStorage = globalThis.localStorage;

afterEach(() => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: originalLocalStorage });
});

describe('appearance backgrounds client contract', () => {
  it('separates protocol activity into distinct reactive states', () => {
    const state = (parts: any[], toolCalls: any[] = [], text = '') =>
      ({ parts, toolCalls, text, agencySteps: [], fallbackEvents: [], contextCheckpoints: [] }) as any;

    expect(resolveBackgroundActivity(state([{ type: 'reasoning', text: 'hmm', isActive: true }]))).toBe('thinking');
    expect(resolveBackgroundActivity(state([{ type: 'tool-call', toolCall: { name: 'search', input: '' } }], [{ name: 'search', input: '' }]))).toBe(
      'tool-running',
    );
    expect(
      resolveBackgroundActivity(state([{ type: 'tool-call', toolCall: { name: 'shell', input: '', out: JSON.stringify({ exitCode: 1, output: 'failed' }) } }])),
    ).toBe('tool-error');
    expect(
      resolveBackgroundActivity(
        state([{ type: 'activity', activity: { id: 'c1', kind: 'context-compaction', status: 'running', scope: 'mid-generation', iteration: 1 } }]),
      ),
    ).toBe('compacting');
    expect(
      resolveBackgroundActivity(
        state([{ type: 'activity', activity: { id: 'c1', kind: 'context-compaction', status: 'error', scope: 'mid-generation', iteration: 1 } }]),
      ),
    ).toBe('compaction-error');
    expect(resolveBackgroundActivity(state([{ type: 'text', text: 'Response' }], [], 'Response'))).toBe('responding');
    expect(
      resolveBackgroundActivity({
        parts: [],
        toolCalls: [],
        text: '',
        agencySteps: [],
        fallbackEvents: [],
        contextCheckpoints: [],
        acpUserPrompt: {
          requestId: 'run:1',
          runId: 'run',
          method: 'cursor/ask_question',
          status: 'pending',
          questions: [],
        },
      } as any),
    ).toBe('awaiting-user');
    expect(resolveBackgroundActivity(state([]))).toBe('pending');
  });

  it('routes every supported effect through its explicit renderer', () => {
    expect(BACKGROUND_RENDERERS).toEqual({
      none: 'css',
      dots: 'css',
      grid: 'css',
      lines: 'css',
      noise: 'css',
      'gradient-flow': 'css',
      aurora: 'css',
      particles: 'canvas2d',
      orb: 'canvas2d',
      'rb-aurora': 'react-bits',
      'rb-soft-aurora': 'react-bits',
      'rb-particles': 'react-bits',
      'rb-plasma': 'react-bits',
      'rb-grainient': 'react-bits',
      'rb-light-rays': 'react-bits',
      'rb-waves': 'react-bits',
      'rb-threads': 'react-bits',
      'rb-ripple-grid': 'react-bits',
    });
  });

  it('falls back safely when the persisted definition is unknown', () => {
    const result = normalizeActiveBackground({ id: 'broken', name: 'Broken', definition: { manifestVersion: '2.0', effect: 'shader' } });
    expect(result.id).toBe('none');
    expect(result.definition.effect).toBe('none');
  });

  it('accepts a valid persisted definition without changing its selection', () => {
    const result = normalizeActiveBackground({
      id: 'valid',
      name: 'Valid',
      isBuiltin: false,
      definition: {
        manifestVersion: '1.0',
        effect: 'orb',
        kind: 'reactive',
        renderer: 'canvas2d',
        colors: ['var(--lk-accent)'],
        opacity: 0.5,
        scale: 72,
        intensity: 0.7,
        speed: 0.6,
        reactive: true,
      },
    });
    expect(result.id).toBe('valid');
    expect(result.definition.effect).toBe('orb');
  });

  it('migrates legacy local presets to the default builtin background', async () => {
    const dotsDefinition = {
      manifestVersion: '1.0' as const,
      effect: 'dots' as const,
      kind: 'static' as const,
      renderer: 'css' as const,
      colors: ['var(--lk-accent)'],
      opacity: 0.16,
      scale: 18,
      intensity: 0.5,
      speed: 0,
      reactive: false,
    };
    const storage = installFakeStorage();
    storage.setItem(
      BACKGROUNDS_STORAGE_KEY,
      JSON.stringify([{ id: 'legacy-custom', name: 'Legacy', pattern: 'dots', color: '#123456', opacity: 0.2, size: 20 }]),
    );
    storage.setItem(ACTIVE_BACKGROUND_STORAGE_KEY, 'legacy-custom');
    let activated = '';

    expect(
      await migrateLegacyBackgrounds([{ id: 'meu-passado', name: 'O meu passado', description: null, definition: dotsDefinition, isBuiltin: true, isActive: true }], async (id) => {
        activated = id;
      }),
    ).toBe(true);
    expect(activated).toBe('meu-passado');
    expect(storage.getItem(BACKGROUNDS_MIGRATION_KEY)).toBe('true');
    expect(storage.getItem(BACKGROUNDS_STORAGE_KEY)).toBeNull();
  });

  it('retains legacy data when activation fails so the migration can retry', async () => {
    const storage = installFakeStorage();
    storage.setItem(BACKGROUNDS_STORAGE_KEY, JSON.stringify([{ id: 'legacy-custom', name: 'Legacy', pattern: 'grid' }]));
    const dotsDefinition = {
      manifestVersion: '1.0' as const,
      effect: 'dots' as const,
      kind: 'static' as const,
      renderer: 'css' as const,
      colors: ['var(--lk-accent)'],
      opacity: 0.16,
      scale: 18,
      intensity: 0.5,
      speed: 0,
      reactive: false,
    };

    expect(
      migrateLegacyBackgrounds([{ id: 'meu-passado', name: 'O meu passado', description: null, definition: dotsDefinition, isBuiltin: true, isActive: true }], async () => {
        throw new Error('offline');
      }),
    ).rejects.toThrow('Could not migrate local backgrounds');
    expect(storage.getItem(BACKGROUNDS_STORAGE_KEY)).not.toBeNull();
    expect(storage.getItem(BACKGROUNDS_MIGRATION_KEY)).toBeNull();
  });
});

function installFakeStorage(): Storage {
  const values = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => {
      values.delete(key);
    },
    setItem: (key, value) => {
      values.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  return storage;
}
