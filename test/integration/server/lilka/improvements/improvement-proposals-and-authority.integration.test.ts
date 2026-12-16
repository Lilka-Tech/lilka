import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { ImprovementProposalRepository } from '@/server/lilka/improvements/domain/repositories/improvement-proposal.repository';
import { ImprovementProposalApplierService } from '@/server/lilka/improvements/domain/services/improvement-proposal-applier.service';
import { agencyImprovementVersion, improvementTargetVersion } from '@/server/lilka/improvements/domain/services/improvement-target-version';
import { LearningAgencyGraphService } from '@/server/lilka/improvements/domain/services/learning-agency-graph.service';
import { MemoryEngineProposalAuthorityService } from '@/server/lilka/improvements/domain/services/memory-engine-proposal-authority.service';
import { MemoryProposalTargetService } from '@/server/lilka/improvements/domain/services/memory-proposal-target.service';
import { ApplyImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/apply-improvement-proposal.use-case';
import { CreateImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/create-improvement-proposal.use-case';
import { QueryImprovementProposalByIdUseCase } from '@/server/lilka/improvements/domain/use-cases/query-improvement-proposal-by-id.use-case';
import { RejectImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/reject-improvement-proposal.use-case';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';
import { nativeMemoryFixture } from '../../../../shared/native-memory-fixture';

describe('Improvement review authority and race serialization', () => {
  async function fixture() {
    const db = await createLilkaSqliteDataSource().initialize();
    const owner = randomUUID();
    const collaborator = randomUUID();
    let principal = owner;
    const project = await db.getRepository(ProjectEntity).save({ name: 'Shared review', remoteId: randomUUID(), ownerId: owner });
    const access = new MemoryEngineAccessService(
      { execute: async () => ({ id: owner, activeAccountId: principal }) } as never,
      db.getRepository(ProjectEntity),
      db.getRepository(TaskEntity),
    );
    const authority = new MemoryEngineProposalAuthorityService(access, db);
    const repository = new ImprovementProposalRepository(db.getRepository(ImprovementProposalEntity));
    const query = new QueryImprovementProposalByIdUseCase(repository, authority);
    const proposal = await repository.create({
      targetType: ImprovementTargetType.MEMORY_ENGINE,
      targetId: randomUUID(),
      projectId: project.id,
      title: 'Reviewed engine',
      metadata: { engineOwner: { type: 'project', id: project.id } },
    });
    const reject = new RejectImprovementProposalUseCase(query, repository, authority, db);
    return {
      db,
      owner,
      collaborator,
      repository,
      query,
      proposal,
      reject,
      authority,
      setPrincipal: (id: string) => {
        principal = id;
      },
    };
  }

  it('allows a collaborator to inspect a shared engine proposal but reserves rejection to its owner', async () => {
    const f = await fixture();
    try {
      f.setPrincipal(f.collaborator);
      expect((await f.query.execute(f.proposal.id)).id).toBe(f.proposal.id);
      await expect(f.reject.execute(f.proposal.id)).rejects.toThrow('Only the verified project owner');
      expect((await f.repository.findById(f.proposal.id))!.status).toBe('pending');
      f.setPrincipal(f.owner);
      expect((await f.reject.execute(f.proposal.id)).status).toBe('rejected');
    } finally {
      await f.db.destroy();
    }
  });

  it('serializes rejection with an in-flight application and keeps the committed effect and status consistent', async () => {
    const f = await fixture();
    let release!: () => void;
    let entered!: () => void;
    let effects = 0;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const apply = new ApplyImprovementProposalUseCase(
      f.query,
      f.repository,
      {
        apply: async (proposal: ImprovementProposalEntity) => {
          await f.authority.assertAllowed(proposal, true);
          entered();
          await gate;
          effects++;
          return { targetType: proposal.targetType, targetId: proposal.targetId, summary: 'controlled effect', details: {} };
        },
      } as never,
      { get: () => undefined } as never,
      f.db,
    );
    try {
      const applying = apply.execute(f.proposal.id);
      await started;
      const rejected = f.reject.execute(f.proposal.id).then(
        () => null,
        (error) => error as Error,
      );
      release();
      await applying;
      expect((await rejected)?.message).toContain('already applied');
      expect(effects).toBe(1);
      expect((await f.repository.findById(f.proposal.id))!.status).toBe('applied');
    } finally {
      release();
      await f.db.destroy();
    }
  });

  it('rejects stale status writes and prevents execution after a rejection has won', async () => {
    const f = await fixture();
    let effects = 0;
    const apply = new ApplyImprovementProposalUseCase(
      f.query,
      f.repository,
      {
        apply: async () => {
          effects++;
          return {};
        },
      } as never,
      { get: () => undefined } as never,
      f.db,
    );
    try {
      await f.reject.execute(f.proposal.id);
      await expect(f.repository.updateStatus(f.proposal.id, ImprovementProposalStatus.APPLIED)).rejects.toThrow('changed during review');
      await expect(apply.execute(f.proposal.id)).rejects.toThrow('already rejected');
      expect(effects).toBe(0);
      expect((await f.repository.findById(f.proposal.id))!.status).toBe('rejected');
    } finally {
      await f.db.destroy();
    }
  });
});

describe('Learning agency graph transactional updates', () => {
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
          {
            id: publish.id,
            name: publish.name,
            agentId: agent.id,
            stepKind: 'normal',
            description: publish.description!,
            allowedNextStepIds: [verificationId],
          },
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
});

describe('COMP-13/14 versioned proposals and memory proposal targets', () => {
  it('applies a reviewed page in a real isolated native SQLite project store, verifies readback and blocks stale overwrite', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-memory-proposal-'));
    const { db, gateway } = await nativeMemoryFixture(join(root, 'fixture.sqlite'));
    const projectId = randomUUID();
    const service = new MemoryProposalTargetService(
      { execute: async () => [{ project: { id: projectId, name: 'Controlled', localFolderPath: root } }, null] } as any,
      gateway,
    );
    try {
      const path = 'events/controlled.md';
      const original = await service.snapshot(projectId, path);
      expect(original.body).toBe(null);
      const body = '# Controlled memory\nA reviewed fact from a synthetic conversation.';
      const applied = await service.apply(projectId, { path, body, expectedVersion: original.version });
      expect(applied.path).toBe(path);
      expect((await service.snapshot(projectId, path)).body).toBe(body);
      expect(await service.apply(projectId, { path, body, expectedVersion: original.version })).toEqual({ path, unchanged: true });
      await expect(service.apply(projectId, { path, body: 'Unreviewed replacement', expectedVersion: original.version })).rejects.toThrow(
        'changed since review',
      );
      expect((await service.snapshot(projectId, path)).body).toBe(body);
    } finally {
      await db.destroy();
      await rm(root, { recursive: true, force: true });
    }
  }, 60000);

  it('requires review despite global auto-apply, rejects a changed target and applies an authorized current-version proposal once', async () => {
    const db = await createLilkaSqliteDataSource().initialize();
    try {
      const agent = await db.getRepository(AgentEntity).save({ name: 'Controlled target', systemPrompt: 'Ask when required.' });
      const proposals = new ImprovementProposalRepository(db.getRepository(ImprovementProposalEntity));
      const query = { execute: async (id: any) => db.getRepository(AgentEntity).findOneByOrFail({ id }) };
      const update = {
        execute: async (id: any, input: any) => {
          await db.getRepository(AgentEntity).update(id, input);
          return query.execute(id);
        },
      };
      const applier = new ImprovementProposalApplierService(
        query as any,
        update as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
      );
      const apply = new ApplyImprovementProposalUseCase(
        { execute: (id: string) => proposals.findById(id) } as any,
        proposals,
        applier,
        { get: () => undefined } as any,
        db,
      );
      const create = new CreateImprovementProposalUseCase(
        proposals,
        undefined,
        { execute: async () => ({ autoApplyImprovementProposals: true }) } as any,
        apply,
      );
      const input = {
        targetType: ImprovementTargetType.AGENT_PROMPT,
        targetId: agent.id,
        title: 'Reduce repeated clarification within a task',
        proposedChange: {
          systemPromptDelta: 'Within this task, do not repeat a clarification already answered.',
          expectedVersion: improvementTargetVersion(agent.systemPrompt!),
        },
        metadata: { requiresReview: true },
        idempotencyKey: randomUUID(),
      };
      const proposal = await create.execute(input);
      expect(proposal.status).toBe('pending');
      expect((await query.execute(agent.id)).systemPrompt).toBe('Ask when required.');
      expect((await create.execute(input)).id).toBe(proposal.id);
      await update.execute(agent.id, { systemPrompt: 'A newer user instruction.' });
      await expect(apply.execute(proposal.id)).rejects.toThrow('changed since review');
      expect((await query.execute(agent.id)).systemPrompt).toBe('A newer user instruction.');
      expect((await proposals.findById(proposal.id))!.status).toBe('pending');
      const fresh = await create.execute({
        ...input,
        idempotencyKey: randomUUID(),
        proposedChange: { ...input.proposedChange, expectedVersion: improvementTargetVersion('A newer user instruction.') },
      });
      const applied = await apply.execute(fresh.id);
      expect(applied.proposal.status).toBe('applied');
      expect((await query.execute(agent.id)).systemPrompt).toBe(
        'A newer user instruction.\n\nWithin this task, do not repeat a clarification already answered.',
      );
      await expect(apply.execute(fresh.id)).rejects.toThrow('already applied');
    } finally {
      await db.destroy();
    }
  });
});
