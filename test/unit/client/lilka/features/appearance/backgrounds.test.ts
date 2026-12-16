import { describe, expect, it } from 'bun:test';
import { BACKGROUND_RENDERERS } from '@/client/lilka/features/appearance/backgrounds/BackgroundCanvas';
import { normalizeActiveBackground } from '@/client/lilka/features/appearance/backgrounds/BackgroundContext';
import { resolveBackgroundActivity } from '@/client/lilka/features/appearance/backgrounds/resolveBackgroundActivity';
import { BUILTIN_BACKGROUND_PRESETS, DEFAULT_ACTIVE_BACKGROUND_NAME } from '@/server/lilka/backgrounds/outbound/seed/appearance-background.seed';

describe('appearance backgrounds client contract', () => {
  it('keeps only No effect, Technical grid and Lines built-in presets with No effect as default', () => {
    expect(DEFAULT_ACTIVE_BACKGROUND_NAME).toBe('Sem efeito');
    const names = BUILTIN_BACKGROUND_PRESETS.map((preset) => preset.name);
    expect(names).toEqual(['Sem efeito', 'Grade técnica', 'Linhas']);
  });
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

  it('renders every supported legacy effect with static CSS', () => {
    expect(BACKGROUND_RENDERERS).toEqual({
      none: 'css',
      dots: 'css',
      grid: 'css',
      lines: 'css',
      noise: 'css',
      'gradient-flow': 'css',
      aurora: 'css',
      particles: 'css',
      orb: 'css',
      'rb-aurora': 'css',
      'rb-soft-aurora': 'css',
      'rb-particles': 'css',
      'rb-plasma': 'css',
      'rb-grainient': 'css',
      'rb-light-rays': 'css',
      'rb-waves': 'css',
      'rb-threads': 'css',
      'rb-ripple-grid': 'css',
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
});
