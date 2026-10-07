import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { ImprovementProposalRepository } from '@/server/lilka/improvements/domain/repositories/improvement-proposal.repository';
import { MemoryEngineProposalAuthorityService } from '@/server/lilka/improvements/domain/services/memory-engine-proposal-authority.service';
import { ApplyImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/apply-improvement-proposal.use-case';
import { QueryImprovementProposalByIdUseCase } from '@/server/lilka/improvements/domain/use-cases/query-improvement-proposal-by-id.use-case';
import { RejectImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/reject-improvement-proposal.use-case';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

async function fixture() {
  const db = await createLilkaSqliteDataSource().initialize();
  const owner = randomUUID(),
    collaborator = randomUUID();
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
  let release!: () => void,
    entered!: () => void,
    effects = 0;
  const gate = new Promise<void>((resolve) => {
      release = resolve;
    }),
    started = new Promise<void>((resolve) => {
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

it('preserves reviewed legacy pending status while keeping later writes conditional', async () => {
  const f = await fixture();
  try {
    await f.db.query('UPDATE improvement_proposal_entity SET status=? WHERE id=?', ['pending_review', f.proposal.id]);
    expect((await f.query.execute(f.proposal.id)).status).toBe('pending');
    expect((await f.reject.execute(f.proposal.id)).status).toBe('rejected');
    await expect(f.repository.updateStatus(f.proposal.id, ImprovementProposalStatus.APPLIED)).rejects.toThrow('changed during review');
  } finally {
    await f.db.destroy();
  }
});
