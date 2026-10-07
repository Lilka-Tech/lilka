import 'reflect-metadata';
import { afterEach, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineMigrationService } from '@/server/lilka/memories/domain/services/memory-engine-migration.service';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';

const opened: DataSource[] = [];
afterEach(async () => {
  await Promise.all(opened.splice(0).map((db) => db.destroy()));
});
const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: 'account-A' } };
async function setup(custom = true) {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [] }).initialize();
  opened.push(db);
  const agencies = custom
    ? [
        {
          id: '00000000-0000-4000-8000-000000000101',
          name: 'Memory Extraction',
          steps: [
            {
              id: 'step',
              name: 'Customized classification',
              curationStage: 'classify',
              description: 'Preserve my custom selection prompt',
              agent: { systemPrompt: 'Custom agent rules' },
            },
          ],
        },
      ]
    : [];
  const hooks = [
    {
      id: 'disabled',
      event: 'generation.after',
      enabled: false,
      revision: 4,
      actions: [
        {
          id: 'action',
          enabled: false,
          kind: 'agency',
          config: { kind: 'agency', memoryScope: 'user', agency: { id: '00000000-0000-4000-8000-000000000101' } },
        },
      ],
    },
  ];
  const snapshots = JSON.stringify({ agencies, hooks });
  const selections: any[] = [];
  db.getRepository = ((entity: any) => ({
    find: async (options: any) => {
      selections.push(options);
      return entity === AgencyEntity ? agencies : hooks;
    },
  })) as any;
  const engines = new MemoryEngineStoreService(db);
  return { db, engines, agencies, hooks, snapshots, selections, migration: new MemoryEngineMigrationService(db, engines) };
}
it('previews without replay, preserves disabled/custom configuration and checkpoints a private idempotent draft', async () => {
  const f = await setup();
  const preview = await f.migration.preview(input);
  expect(preview.pending).toBe(true);
  expect(preview.historyReplay).toBe(false);
  expect(preview.hooks[0].enabled).toBe(false);
  const preserved = await f.migration.migrate(input, { expectedDigest: preview.digest, decision: 'preserve' });
  expect(preserved.pending).toBe(true);
  const draft = await f.engines.readDraft(input, preserved.checkpoint!.draftId!);
  expect(draft!.document.stages[0].prompt).toContain('Custom agent rules');
  const retry = await f.migration.migrate(input, { expectedDigest: preview.digest, decision: 'preserve' });
  expect(retry.checkpoint?.draftId).toBe(draft!.id);
  expect(await f.engines.listDrafts(input)).toHaveLength(1);
  expect(await f.engines.listDrafts({ ...input, scope: { ...input.scope, id: 'account-B' } })).toHaveLength(0);
  expect(JSON.stringify({ agencies: f.agencies, hooks: f.hooks })).toBe(f.snapshots);
});
it('rejects changed configuration and records an explicit standard choice without touching hooks', async () => {
  const f = await setup();
  const before = await f.migration.preview(input);
  f.hooks[0].revision++;
  await expect(f.migration.migrate(input, { expectedDigest: before.digest, decision: 'defaults' })).rejects.toThrow('configuration changed');
  const fresh = await f.migration.preview(input);
  const result = await f.migration.migrate(input, { expectedDigest: fresh.digest, decision: 'defaults' });
  expect(result.pending).toBe(false);
  expect(result.checkpoint?.decision).toBe('defaults');
  expect(f.hooks[0].enabled).toBe(false);
});
it('scope-selects agencies/hooks and keeps default empty installation migration nonblocking', async () => {
  const f = await setup(false);
  f.hooks.length = 0;
  const project = { ...input, scope: { type: MemoryStoreScopeType.PROJECT, id: 'project-A' }, project: { id: 'project-A' } };
  const preview = await f.migration.preview(project);
  expect(preview.pending).toBe(false);
  expect(f.selections[1].where[0]).toEqual({ projectId: 'project-A', name: 'Memory Extraction' });
  expect(f.selections[1].where[1].originProjectId).toBe('project-A');
  expect(f.selections[1].where[1].projectId._type).toBe('isNull');
  expect(f.selections[0].where).toEqual({ ownerType: 'project', ownerId: 'project-A' });
});

it('recognizes a real canonical terminal graph and portable ownership without hiding stage customization', async () => {
  const { createLilkaSqliteDataSource } = await import('../../../../../shared/lilka-sqlite-test-db');
  const { ProjectEntity } = await import('@/server/lilka/projects/domain/entities/project.entity');
  const { StepEntity } = await import('@/server/lilka/steps/domain/entities/step.entity');
  const { MEMORY_REVIEW_STEP_DESCRIPTION, MEMORY_EXTRACT_STEP_DESCRIPTION, MEMORY_NOTIFICATION_STEP_DESCRIPTION } = await import(
    '@/server/lilka/agencies/outbound/seed/system-agencies.seed'
  );
  const db = await createLilkaSqliteDataSource().initialize();
  opened.push(db);
  const project = await db.getRepository(ProjectEntity).save({ name: 'Portable memory project' });
  const another = await db.getRepository(ProjectEntity).save({ name: 'Other memory project' });
  const agency = await db.getRepository(AgencyEntity).save({ name: 'Memory Extraction', description: 'Default linear graph', originProjectId: project.id });
  const unrelated = await db
    .getRepository(AgencyEntity)
    .save({ name: 'Memory Extraction', description: 'Foreign portable graph', projectId: another.id, originProjectId: project.id });
  const stages = [
    ['classify', MEMORY_REVIEW_STEP_DESCRIPTION],
    ['operational', MEMORY_EXTRACT_STEP_DESCRIPTION],
    ['summary', MEMORY_NOTIFICATION_STEP_DESCRIPTION],
  ] as const;
  const steps = [];
  for (const [curationStage, description] of stages)
    steps.push(await db.getRepository(StepEntity).save({ name: curationStage, agencyId: agency.id, curationStage, description }));
  const final = await db.getRepository(StepEntity).save({ name: 'Final', agencyId: agency.id, stepKind: 'final' });
  await db.getRepository(StepEntity).save({ name: 'Fail', agencyId: agency.id, stepKind: 'fail' });
  for (let index = 0; index < steps.length; index++)
    await db.getRepository(StepEntity).update(steps[index].id, { allowedNextStepIds: [steps[index + 1]?.id ?? final.id] });
  await db.getRepository(AgencyEntity).update(agency.id, { entryStepId: steps[0].id });
  const target = { ...input, scope: { type: MemoryStoreScopeType.PROJECT, id: project.id }, project };
  const migration = new MemoryEngineMigrationService(db, new MemoryEngineStoreService(db));
  const preview = await migration.preview(target);
  expect(preview.agencies.map((agency) => agency.id)).toEqual([agency.id]);
  expect(preview.agencies.map((agency) => agency.id)).not.toContain(unrelated.id);
  expect(preview.agencies[0].steps).toHaveLength(3);
  expect(preview.customized).toBe(false);
  expect(preview.pending).toBe(false);
  await db.getRepository(StepEntity).update(steps[0].id, { curationStage: 'operational' });
  expect((await migration.preview(target)).customized).toBe(true);
});
