import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { ImprovementProposalRepository } from '@/server/lilka/improvements/domain/repositories/improvement-proposal.repository';
import { CreateImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/create-improvement-proposal.use-case';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';

describe('ImprovementProposalRepository (SQLite TypeORM persistence)', () => {
  let dataSource: DataSource;
  let repository: ImprovementProposalRepository;

  beforeEach(async () => {
    dataSource = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [ImprovementProposalEntity],
    }).initialize();
    repository = new ImprovementProposalRepository(dataSource.getRepository(ImprovementProposalEntity));
  });

  afterEach(async () => {
    await dataSource?.destroy();
  });

  test('persists proposals, deduplicates by idempotencyKey, filters findAll, and guards updateStatus with optimistic locking', async () => {
    const first = await repository.create({
      targetType: ImprovementTargetType.AGENT_PROMPT,
      targetName: 'Code Reviewer',
      title: 'Tighten Security Review Checklist',
      rationale: 'Missed SQL injection checks in PR review',
      proposedChange: { systemPromptDelta: 'Always verify parameterized queries.' },
      idempotencyKey: 'security-checklist-v1',
    });

    const deduplicated = await repository.create({
      targetType: ImprovementTargetType.AGENT_PROMPT,
      targetName: 'Code Reviewer',
      title: 'Duplicate ignored',
      idempotencyKey: 'security-checklist-v1',
    });
    expect(deduplicated.id).toBe(first.id);
    expect(deduplicated.title).toBe('Tighten Security Review Checklist');

    const second = await repository.create({
      targetType: ImprovementTargetType.SKILL,
      targetName: 'deploy-check',
      title: 'Check TLS certificates',
      rationale: 'Second iteration',
      proposedChange: { content: 'Check TLS certificates.' },
    });

    expect(new Set([first.id, second.id]).size).toBe(2);
    const fetched = await repository.findById(second.id);
    expect(fetched?.rationale).toBe('Second iteration');
    expect(fetched?.status).toBe(ImprovementProposalStatus.PENDING);

    const updated = await repository.updateStatus(first.id, ImprovementProposalStatus.APPLIED);
    expect(updated.status).toBe(ImprovementProposalStatus.APPLIED);

    await expect(repository.updateStatus(first.id, ImprovementProposalStatus.REJECTED, ImprovementProposalStatus.PENDING)).rejects.toBeInstanceOf(
      ConflictException,
    );

    const pendingOnly = await repository.findAll({ status: ImprovementProposalStatus.PENDING });
    expect(pendingOnly.map((item) => item.id)).toEqual([second.id]);

    const appliedOnly = await repository.findAll({ status: ImprovementProposalStatus.APPLIED });
    expect(appliedOnly.map((item) => item.id)).toEqual([first.id]);
  });

  test('CreateImprovementProposalUseCase persists safe proposals and rejects forged server-owned provenance', async () => {
    const useCase = new CreateImprovementProposalUseCase(repository);

    const created = await useCase.execute({
      targetType: ImprovementTargetType.AGENT_PROMPT,
      title: 'Verify parameterized queries',
      rationale: 'Prevent SQL injection',
    });
    expect(created.status).toBe(ImprovementProposalStatus.PENDING);
    expect((await repository.findById(created.id))?.title).toBe('Verify parameterized queries');

    await expect(
      useCase.execute({
        targetType: ImprovementTargetType.AGENT_PROMPT,
        title: 'Forged compensation',
        metadata: { compensationEffectId: 'effect-1' },
      }),
    ).rejects.toThrow(/Compensation provenance is server-owned/);

    await expect(
      useCase.execute({
        targetType: ImprovementTargetType.AGENT_PROMPT,
        title: 'Forged learning signal',
        metadata: { learningSignalId: 'sig-1' },
      }),
    ).rejects.toThrow(/Learning provenance is server-owned/);
  });
});
