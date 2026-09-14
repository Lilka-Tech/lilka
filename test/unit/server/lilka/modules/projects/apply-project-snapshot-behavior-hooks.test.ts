import { expect, it, mock } from 'bun:test';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

const projectId = '00000000-0000-4000-8000-000000000001';

it('updates existing native behavior hooks by nativeKey on import', async () => {
  const existing = {
    id: 'hook-existing',
    projectId,
    behaviorKey: 'memory-extraction',
    event: 'Stop',
    kind: 'native',
    nativeKey: 'codex.stop',
    name: 'Stop',
    description: 'old',
    enabled: false,
    matcher: null,
    handlers: [{ type: 'agency', workflowMode: 'complex', prompt: '' }],
    sortOrder: 9,
  };
  const saved: unknown[] = [];
  const useCase = Object.assign(Object.create(ApplyProjectSnapshotUseCase.prototype), {
    _logger: { warn() {}, info() {} },
    projects: { findById: async () => ({ id: projectId, name: 'Project' }), findAll: async () => [], update: async () => {} },
    refs: { resolveMappedLocalId: async () => null, registerMapping: async () => {} },
    behaviorHookBindings: {
      findOne: async ({ where }: { where: { nativeKey?: string } }) => (where.nativeKey === 'codex.stop' ? existing : null),
      save: async (row: unknown) => {
        saved.push(row);
        return row;
      },
      create: (row: unknown) => row,
    },
    behaviorHooks: { ensureNativeHooks: mock(async () => {}) },
    behaviorSettings: { findOne: async () => null, create: (row: unknown) => row, save: async (row: unknown) => row },
  });
  const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
  snapshot.meta.name = 'Portable';
  snapshot.harness.behaviors = [
    {
      ref: 'behavior:memory-extraction',
      key: 'memory-extraction',
      enabled: true,
      prompts: {},
      agentRef: null,
      hooks: [
        {
          event: 'Stop',
          kind: 'native',
          nativeKey: 'codex.stop',
          name: 'Stop',
          description: 'imported',
          enabled: true,
          matcher: null,
          handlers: [{ type: 'agency', workflowMode: 'simple', stepIds: ['step-1'], prompt: 'remember' }],
          sortOrder: 9,
        },
      ],
    },
  ];
  await (useCase as any).applyBehaviorHooks(projectId, 'memory-extraction', snapshot.harness.behaviors[0].hooks);
  expect(saved).toHaveLength(1);
  expect((saved[0] as typeof existing).enabled).toBe(true);
  expect((saved[0] as typeof existing).handlers[0]?.workflowMode).toBe('simple');
  expect((saved[0] as typeof existing).handlers[0]?.prompt).toBe('remember');
});
