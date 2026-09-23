import { expect, it } from 'bun:test';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

it('decodes a v12 package into the Hook-only v13 snapshot contract', () => {
  const legacy = structuredClone(EMPTY_PROJECT_SNAPSHOT) as Record<string, unknown> & { harness: Record<string, unknown> };
  legacy.schemaVersion = 12;
  legacy.harness.behaviors = [{ ref: 'behavior:memory-extraction', key: 'memory-extraction', enabled: true, prompts: {}, agentRef: null, hooks: [] }];
  legacy.harness.sessionContextHooks = [{ event: 'Stop', name: 'legacy instruction', enabled: true }];
  legacy.harness.hooks = [
    {
      ref: 'hook:portable',
      event: { boundary: 'context', phase: 'before' },
      resolution: 'compose',
      enabled: true,
      order: 0,
      condition: null,
      migrationSource: null,
      actions: [
        {
          ref: 'hook:portable/action',
          kind: 'transform',
          enabled: true,
          order: 0,
          condition: null,
          reference: { type: 'transform', ref: 'transform:compression' },
          config: {},
          failurePolicy: { kind: 'continue' },
        },
      ],
    },
  ];
  const migrated = ProjectSnapshotSchema.parse(legacy);
  expect(migrated.schemaVersion).toBe(13);
  expect(migrated.harness.hooks?.[0]).toMatchObject({ ref: 'hook:portable', actions: [{ reference: { ref: 'transform:compression' } }] });
  expect('behaviors' in migrated.harness).toBe(false);
  expect('sessionContextHooks' in migrated.harness).toBe(false);
});
