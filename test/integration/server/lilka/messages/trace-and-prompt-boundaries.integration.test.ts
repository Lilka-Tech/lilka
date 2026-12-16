import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource, EntitySchema } from 'typeorm';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { PromptDirectiveResolverService } from '@/server/lilka/messages/domain/services/prompt-directive-resolver.service';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { createTestApp, modules } from '../setup';

describe('Personal execution trace isolation and revocation', () => {
  it('records personal curation under its principal without adopting another task trace', async () => {
    const mapping = new EntitySchema({
      name: 'TaskEntity',
      target: TaskEntity,
      tableName: 'task_entity',
      columns: {
        id: { type: String, primary: true },
        projectId: { type: String, nullable: true },
        userProfileId: { type: String, nullable: true },
        triggerExecution: { type: 'simple-json', nullable: true },
        debugTraceId: { type: String, nullable: true },
        agencyId: { type: String, nullable: true },
        stepId: { type: String, nullable: true },
      },
    });
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [mapping, ExecutionTraceEntity, TraceEventEntity, ExecutionModelCallEntity],
      synchronize: true,
    }).initialize();
    try {
      await db.query('CREATE TABLE curation_batch_entity(id TEXT, authority TEXT, state TEXT)');
      const tasks = db.getRepository(TaskEntity);
      const traces = db.getRepository(ExecutionTraceEntity);
      const events = db.getRepository(TraceEventEntity);
      const service = new ExecutionTraceService(
        { warn() {} } as any,
        traces,
        events,
        {} as any,
        {} as any,
        tasks,
        {} as any,
        new TraceRedactionService(),
        undefined,
        db,
      );
      const principalId = randomUUID();
      const batchId = randomUUID();
      const id = randomUUID();
      const authority = { principalId, batchId, target: { type: 'user', id: principalId } };
      await db.query('INSERT INTO curation_batch_entity VALUES (?,?,?)', [batchId, JSON.stringify(authority), 'running']);
      const foreign = await traces.save({ projectId: null, principalId: randomUUID(), taskId: randomUUID(), status: 'running' });
      await tasks.save({ id, userProfileId: principalId, debugTraceId: foreign.id, triggerExecution: { curation: authority } as any });
      const concurrent = await Promise.all([service.ensureTaskTrace(id), service.ensureTaskTrace(id)]);
      expect(concurrent[0]?.id).toBe(concurrent[1]?.id);
      const created = concurrent[0];
      expect(created?.projectId).toBeNull();
      expect(created?.principalId).toBe(principalId);
      expect(created?.taskId).toBe(id);
      expect(created?.id).not.toBe(foreign.id);
      expect((await service.ensureTaskTrace(id))?.id).toBe(created?.id);
      expect((await tasks.findOneByOrFail({ id })).debugTraceId).toBe(created?.id);
      expect((await service.startTask(id))?.id).toBe(created?.id);
      const event = await service.appendTaskEvent(id, { type: 'curation.test', payload: { synthetic: true }, idempotencyKey: 'test' });
      expect(event?.traceId).toBe(created?.id);
      expect(event?.sequence).toBe(2);
      expect(await events.count()).toBe(2);
      const invalidId = randomUUID();
      await tasks.save({ id: invalidId, userProfileId: randomUUID(), triggerExecution: { curation: authority } as any });
      expect(await service.ensureTaskTrace(invalidId)).toBeNull();
      const ordinaryId = randomUUID();
      await tasks.save({ id: ordinaryId, userProfileId: principalId });
      expect(await service.ensureTaskTrace(ordinaryId)).toBeNull();
      await db.query("UPDATE curation_batch_entity SET state = 'cancelled'");
      const calls = db.getRepository(ExecutionModelCallEntity);
      const call = await calls.save({
        executionId: created!.id,
        idempotencyKey: 'revoked-call',
        preparedAt: new Date(),
        status: 'streaming',
        usage: { diagnostic: 'PRIVATE_OLD_USAGE' },
      });
      const journal = new ExecutionJournalService(calls, {} as any, service, new TraceRedactionService(), db);
      await expect(journal.startModelCall({ executionId: created!.id, idempotencyKey: 'revoked-call' })).rejects.toThrow('revoked');
      await expect(journal.markModelCallSent(call.id)).rejects.toThrow('revoked');
      await expect(journal.correlateMessage(call.id, randomUUID())).rejects.toThrow('revoked');
      expect((await calls.findOneByOrFail({ id: call.id })).status).toBe('streaming');
      await journal.closeModelCall(call.id, 'completed', { usage: { diagnostic: 'PRIVATE_LATE_USAGE' } });
      const closed = await calls.findOneByOrFail({ id: call.id });
      expect(closed.status).toBe('cancelled');
      expect(closed.usage).toBeNull();
      expect(await events.count()).toBe(2);
      await journal.closeModelCall(call.id, 'completed', { usage: { diagnostic: 'PRIVATE_REPLAY' } });
      expect((await calls.findOneByOrFail({ id: call.id })).usage).toBeNull();
      const stale = await calls.save({ executionId: created!.id, idempotencyKey: 'stale-revoked', preparedAt: new Date(), status: 'prepared' });
      expect(await journal.recoverOpenLifecycles(new Date(Date.now() + 60_000))).toBe(1);
      expect((await calls.findOneByOrFail({ id: stale.id })).status).toBe('cancelled');
      expect(await journal.recoverOpenLifecycles(new Date(Date.now() + 60_000))).toBe(0);
      expect(await events.count()).toBe(2);
      await expect(service.appendTaskEvent(id, { type: 'curation.test', payload: { private: 'late' } })).rejects.toThrow('revoked');
      expect(await events.count()).toBe(2);
      const revokedId = randomUUID();
      await tasks.save({ id: revokedId, userProfileId: principalId, triggerExecution: { curation: authority } as any });
      await expect(service.ensureTaskTrace(revokedId)).rejects.toThrow('revoked');
      expect(await traces.count()).toBe(2);
      expect((await tasks.findOneByOrFail({ id: revokedId })).debugTraceId).toBeNull();
    } finally {
      await db.destroy();
    }
  });
});

describe('Prompt directive project boundaries and global skills', () => {
  let app: any;
  let root: string;
  let project: ProjectEntity;
  let database: DataSource;
  let resolver: PromptDirectiveResolverService;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'lilka-prompt-boundary-'));
    await mkdir(join(root, 'a'));
    await mkdir(join(root, 'b'));
    await writeFile(join(root, 'a', 'inside.txt'), 'OWNED_INSIDE');
    await writeFile(join(root, 'b', 'outside.txt'), 'FOREIGN_SENTINEL');
    await symlink(join(root, 'b', 'outside.txt'), join(root, 'a', 'escape.txt'));
    ({ app } = await createTestApp([modules.messages]));
    database = app.get(DataSource);
    resolver = app.get(PromptDirectiveResolverService);
    project = await database.getRepository(ProjectEntity).save({ name: 'Prompt boundary', localFolderPath: join(root, 'a') });
  }, 30_000);

  afterAll(async () => {
    await app?.close();
    if (root) await rm(root, { recursive: true, force: true });
  });

  it('rejects external files and symlink escapes in user input and command templates', async () => {
    for (const file of [join(root, 'b', 'outside.txt'), join(root, 'a', 'escape.txt')]) {
      await expect(resolver.resolve(`Read @${file}`, project.id as never)).rejects.toThrow('boundary');
      const command = await database
        .getRepository(CommandEntity)
        .save({ projectId: project.id, name: `boundary-${crypto.randomUUID()}`, description: 'Boundary', inputTemplate: `Read @${file} {{input}}` });
      await expect(resolver.resolve(`/${command.name} input`, project.id as never, command.id as never, 'harness')).rejects.toThrow('boundary');
    }
  });

  it('resolves internal relative and absolute mentions using the project folder', async () => {
    for (const path of ['inside.txt', join(root, 'a', 'inside.txt')]) {
      const result = await resolver.resolve(`Read @${path}`, project.id as never);
      expect(result.parts).toHaveLength(1);
      expect(result.parts[0]).toMatchObject({ textPreview: 'OWNED_INSIDE' });
    }
  });

  it('fails explicitly when a project has no folder or no longer exists', async () => {
    const missingFolder = await database.getRepository(ProjectEntity).save({ name: 'No folder' });
    for (const id of [missingFolder.id, crypto.randomUUID()]) {
      await expect(resolver.resolve(`Read @${join(root, 'a', 'inside.txt')}`, id as never)).rejects.toThrow('project');
    }
  });

  it('uses installed skills globally but refuses ambiguous names', async () => {
    const foreignProject = await database.getRepository(ProjectEntity).save({ name: 'Skill origin', localFolderPath: join(root, 'b') });
    const name = `GlobalSkill${Date.now()}`;
    const skill = await database.getRepository(SkillEntity).save({ name, description: 'Provenance is not ownership', originProjectId: foreignProject.id });
    await database.getRepository(SkillFileEntity).save({ skill, path: 'SKILL.md', content: 'GLOBAL_SKILL_SENTINEL' });
    for (const projectId of [project.id, undefined]) {
      const result = await resolver.resolve(`Use //${name}`, projectId as never);
      expect(result.explicitSkills.map((entry) => entry.id)).toEqual([skill.id]);
      expect(JSON.stringify(result.parts)).toContain('GLOBAL_SKILL_SENTINEL');
    }
    const command = await database
      .getRepository(CommandEntity)
      .save({ projectId: project.id, name: `skill-${crypto.randomUUID()}`, description: 'Global skill', inputTemplate: `//${name} {{input}}` });
    const expanded = await resolver.resolve(`/${command.name} input`, project.id as never, command.id as never, 'harness');
    expect(expanded.explicitSkills.map((entry) => entry.id)).toEqual([skill.id]);
    await database.getRepository(SkillEntity).save({ name, description: 'Ambiguous duplicate', originProjectId: project.id });
    await expect(resolver.resolve(`Use //${name}`, project.id as never)).rejects.toThrow('ambiguous');
  });
});
