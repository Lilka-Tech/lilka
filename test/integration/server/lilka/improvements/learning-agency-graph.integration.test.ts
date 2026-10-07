import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { agencyImprovementVersion } from '@/server/lilka/improvements/domain/services/improvement-target-version';
import { LearningAgencyGraphService } from '@/server/lilka/improvements/domain/services/learning-agency-graph.service';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

it('adds a connected verification gate transactionally, preserves old instructions and denies stale/cyclic/foreign graphs', async () => {
  const db = await createLilkaSqliteDataSource().initialize();
  try {
    const principal = randomUUID();
    const project = await db.getRepository(ProjectEntity).save({ name: 'Review project' });
    const foreignProject = await db.getRepository(ProjectEntity).save({ name: 'Foreign project' });
    const agent = await db.getRepository(AgentEntity).save({ name: 'Publisher', scopeProjectId: project.id });
    const foreign = await db.getRepository(AgentEntity).save({ name: 'Foreign', scopeProjectId: foreignProject.id });
    const agency = await db
      .getRepository(AgencyEntity)
      .save({ name: 'Local publication', description: 'Publish local controlled content', projectId: project.id });
    const terminal = await db
      .getRepository(StepEntity)
      .save({ agencyId: agency.id, name: 'Complete', stepKind: 'final', allowedNextStepIds: [], description: null });
    const publish = await db.getRepository(StepEntity).save({
      agencyId: agency.id,
      agentId: agent.id,
      name: 'Publish',
      stepKind: 'normal',
      description: 'Publish only locally.',
      allowedNextStepIds: [terminal.id],
    });
    await db.getRepository(AgencyEntity).update(agency.id, { entryStepId: publish.id });
    const snapshot = await db.getRepository(AgencyEntity).findOneOrFail({ where: { id: agency.id }, relations: { steps: true } });
    const verificationId = randomUUID();
    const graph = {
      entryStepId: publish.id,
      steps: [
        { id: publish.id, name: publish.name, agentId: agent.id, stepKind: 'normal', description: publish.description!, allowedNextStepIds: [verificationId] },
        {
          id: verificationId,
          name: 'Verify rendered page',
          agentId: agent.id,
          stepKind: 'quality_gate',
          description: 'Read the local page, compare the published body and fail on mismatch.',
          allowedNextStepIds: [terminal.id],
        },
        { id: terminal.id, name: terminal.name, agentId: null, stepKind: 'final', description: null, allowedNextStepIds: [] },
      ],
    };
    const access = new MemoryEngineAccessService(
      { execute: async () => ({ id: principal, activeAccountId: principal }) } as never,
      db.getRepository(ProjectEntity),
      db.getRepository(TaskEntity),
    );
    const service = new LearningAgencyGraphService(db, access);
    const input = {
      projectId: project.id,
      agencyId: agency.id,
      expectedVersion: agencyImprovementVersion(snapshot),
      graph,
      expectedPrincipal: principal,
      operationId: randomUUID(),
    };
    const clone = () => structuredClone(graph);
    let bad = clone();
    bad.steps[1].allowedNextStepIds = [publish.id];
    await expect(service.apply({ ...input, graph: bad })).rejects.toThrow('cycle');
    bad = clone();
    bad.steps[1].agentId = foreign.id;
    await expect(service.apply({ ...input, graph: bad })).rejects.toThrow('another project');
    bad = clone();
    bad.steps[0].description = 'Removed original procedure';
    await expect(service.apply({ ...input, graph: bad })).rejects.toThrow('preserve');
    bad = clone();
    bad.entryStepId = randomUUID() as never;
    await expect(service.apply({ ...input, graph: bad })).rejects.toThrow('entry does not exist');
    expect(await db.getRepository(StepEntity).countBy({ agencyId: agency.id })).toBe(2);
    expect((await service.apply(input)).validated).toBe(true);
    expect(await db.getRepository(StepEntity).countBy({ agencyId: agency.id })).toBe(3);
    const after = await db.getRepository(AgencyEntity).findOneOrFail({ where: { id: agency.id }, relations: { steps: true } });
    expect(after.steps.find((step) => step.id === verificationId)!.description).toContain('fail on mismatch');
    expect(after.steps.find((step) => step.id === publish.id)!.allowedNextStepIds).toEqual([verificationId]);
    expect((await service.apply(input)).reconciled).toBe(true);
    expect(await db.getRepository(StepEntity).countBy({ agencyId: agency.id })).toBe(3);
    await expect(service.apply({ ...input, operationId: randomUUID() })).rejects.toThrow('changed since graph review');
    await db.getRepository(ProjectEntity).update(project.id, { remoteId: randomUUID(), ownerId: randomUUID() });
    await expect(service.apply({ ...input, expectedVersion: agencyImprovementVersion(after) })).rejects.toThrow('project owner');
  } finally {
    await db.destroy();
  }
});
