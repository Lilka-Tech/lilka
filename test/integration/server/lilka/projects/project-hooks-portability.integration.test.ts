import { describe, expect, it } from 'bun:test';
import {
  EMPTY_PROJECT_SNAPSHOT,
  type PortableProjectHook,
  PortableProjectHookSchema,
  ProjectSnapshotSchema,
  reconcilePortableProjectHooks,
} from '@/server/shared/schemas/project-snapshot.schema';

const hook = (overrides: Partial<PortableProjectHook> = {}): PortableProjectHook => ({
  ref: 'hook:project:context',
  event: 'user_message_before',
  resolution: 'compose',
  enabled: true,
  order: 4,
  condition: { op: 'eq', path: 'trigger.kind', value: 'message' },
  migrationSource: null,
  actions: [
    {
      ref: 'action:project:memory',
      kind: 'retrieval',
      enabled: true,
      order: 2,
      condition: null,
      reference: { type: 'retrieval', ref: 'retrieval:project-memory' },
      config: { limit: 8 },
      failurePolicy: { kind: 'retry', maxAttempts: 2, delayMs: 50 },
    },
  ],
  ...overrides,
});

describe('Project Hook snapshot portability', () => {
  it('exports the v13 Hook contract without local IDs', () => {
    const parsed = ProjectSnapshotSchema.parse({
      ...structuredClone(EMPTY_PROJECT_SNAPSHOT),
      harness: { ...structuredClone(EMPTY_PROJECT_SNAPSHOT.harness), hooks: [hook()] },
    });
    expect(parsed.schemaVersion).toBe(13);
    expect(JSON.stringify(parsed.harness.hooks)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i);
  });

  it('migrates an old RTK flag into a portable tool Hook', () => {
    const legacy = {
      ...structuredClone(EMPTY_PROJECT_SNAPSHOT),
      schemaVersion: 11,
      meta: { ...structuredClone(EMPTY_PROJECT_SNAPSHOT.meta), useRtk: true },
      harness: { ...structuredClone(EMPTY_PROJECT_SNAPSHOT.harness), hooks: undefined },
    };
    expect(ProjectSnapshotSchema.parse(legacy).harness.hooks).toContainEqual(
      expect.objectContaining({
        ref: 'legacy:project:rtk',
        event: 'tool_calling_after',
        actions: [expect.objectContaining({ kind: 'tool', reference: { type: 'tool', ref: 'tool:rtk_filter_text' } })],
      }),
    );
  });

  it('migrates enabled memory injection into a retrieval Hook', () => {
    const legacy = {
      ...structuredClone(EMPTY_PROJECT_SNAPSHOT),
      schemaVersion: 11,
      harness: { ...structuredClone(EMPTY_PROJECT_SNAPSHOT.harness), hooks: undefined },
    };
    expect(ProjectSnapshotSchema.parse(legacy).harness.hooks?.map((item) => item.ref)).toContain('legacy:project:memory-context');
  });

  it('preserves a disabled legacy memory outcome by omitting its Hook', () => {
    const legacy = {
      ...structuredClone(EMPTY_PROJECT_SNAPSHOT),
      schemaVersion: 11,
      meta: { ...structuredClone(EMPTY_PROJECT_SNAPSHOT.meta), injectMemoryContext: false },
      harness: { ...structuredClone(EMPTY_PROJECT_SNAPSHOT.harness), hooks: undefined },
    };
    expect(ProjectSnapshotSchema.parse(legacy).harness.hooks?.map((item) => item.ref)).not.toContain('legacy:project:memory-context');
  });

  it('imports portable refs unchanged on a second installation', () => {
    expect(reconcilePortableProjectHooks([], [hook()], new Set(['retrieval:project-memory'])).hooks).toEqual([hook()]);
  });

  it('rejects a bare installation-local Hook ID', () => {
    expect(() => PortableProjectHookSchema.parse(hook({ ref: '6f81de04-2adf-41a0-832a-a75444615445' }))).toThrow(
      'Hook snapshot refs must not contain bare local IDs',
    );
  });

  it('disables an Action whose required binding is unavailable', () => {
    const result = reconcilePortableProjectHooks([], [hook()], new Set());
    expect(result.hooks[0]?.actions[0]?.enabled).toBe(false);
    expect(result.diagnostics).toEqual([
      { hookRef: 'hook:project:context', actionRef: 'action:project:memory', code: 'HOOK_REFERENCE_UNAVAILABLE', reference: 'retrieval:project-memory' },
    ]);
  });

  it('preserves customization, condition, order, and failure policy', () => {
    const imported = reconcilePortableProjectHooks([], [hook()], new Set(['retrieval:project-memory'])).hooks[0]!;
    expect(imported).toMatchObject({
      order: 4,
      condition: { op: 'eq', value: 'message' },
      actions: [{ order: 2, config: { limit: 8 }, failurePolicy: { kind: 'retry', maxAttempts: 2, delayMs: 50 } }],
    });
  });

  it('keeps current state unchanged when snapshot validation fails', () => {
    const current = [hook()];
    expect(() => PortableProjectHookSchema.parse({ ...hook(), actions: [{ ...hook().actions[0], ref: '' }] })).toThrow();
    expect(current).toEqual([hook()]);
  });

  it('replaces the same portable Hook ref instead of duplicating it', () => {
    const result = reconcilePortableProjectHooks([hook()], [hook({ enabled: false })], new Set(['retrieval:project-memory']));
    expect(result.hooks).toEqual([hook({ enabled: false })]);
  });

  it('is byte-stable on a second import', () => {
    const first = reconcilePortableProjectHooks([], [hook()], new Set(['retrieval:project-memory']));
    const second = reconcilePortableProjectHooks(first.hooks, [hook()], new Set(['retrieval:project-memory']));
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it('orders imported Hooks deterministically by order then portable ref', () => {
    const result = reconcilePortableProjectHooks(
      [],
      [hook({ ref: 'hook:z', order: 1 }), hook({ ref: 'hook:a', order: 1 }), hook({ ref: 'hook:first', order: 0 })],
      new Set(['retrieval:project-memory']),
    );
    expect(result.hooks.map((item) => item.ref)).toEqual(['hook:first', 'hook:a', 'hook:z']);
  });
});

describe('removed decision gates at the portable import boundary', () => {
  const decision = { op: 'gte', path: 'decision.run.probability', value: 0.7 };
  for (const location of ['hook', 'action', 'config'] as const) {
    it(`disables and diagnoses a legacy ${location} gate while preserving its configuration`, () => {
      const legacy = hook();
      if (location === 'hook') legacy.condition = { op: 'all', conditions: [legacy.condition, { op: 'not', condition: decision }] };
      if (location === 'action') legacy.actions[0]!.condition = decision;
      if (location === 'config') legacy.actions[0]!.config.condition = decision;
      const result = reconcilePortableProjectHooks([], [legacy], new Set(['retrieval:project-memory']));
      expect(result.hooks[0]).toEqual({ ...legacy, enabled: false });
      expect(result.diagnostics).toEqual([{ hookRef: legacy.ref, actionRef: null, code: 'SYSTEM_ONE_REMOVED_REVIEW_REQUIRED', reference: 'decision.*' }]);
      expect(reconcilePortableProjectHooks(result.hooks, [legacy], new Set(['retrieval:project-memory']))).toEqual(result);
      expect(legacy.enabled).toBe(true);
    });
  }
  it('preserves deterministic imports beside an unsupported legacy gate', () => {
    const deterministic = hook({ ref: 'hook:deterministic' });
    const legacy = hook({ condition: decision });
    const result = reconcilePortableProjectHooks([], [deterministic, legacy], new Set(['retrieval:project-memory']));
    expect(result.hooks.find((item) => item.ref === deterministic.ref)).toEqual(deterministic);
    expect(result.diagnostics).toHaveLength(1);
  });
});
