import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { EvalProposalEntity } from '@/server/lilka/evals/domain/entities/eval-proposal.entity';
import { EvalProposalRepository } from '@/server/lilka/evals/domain/repositories/eval-proposal.repository';
import { CreateEvalProposalUseCase } from '@/server/lilka/evals/domain/use-cases/create-eval-proposal.use-case';
import { EvalProposalStatus } from '@/server/shared/enums/evals/eval-proposal-status.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';

describe('EvalProposalRepository (SQLite TypeORM persistence)', () => {
  let dataSource: DataSource;
  let repository: EvalProposalRepository;

  beforeEach(async () => {
    dataSource = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [EvalProposalEntity],
    }).initialize();
    repository = new EvalProposalRepository(dataSource.getRepository(EvalProposalEntity));
  });

  afterEach(async () => {
    await dataSource?.destroy();
  });

  test('persists proposals, deduplicates by idempotencyKey, filters findAll, and guards updateStatus with optimistic locking', async () => {
    const first = await repository.create({
      targetType: EvalTargetType.AGENT_PROMPT,
      targetName: 'Code Reviewer',
      title: 'Tighten Security Review Checklist',
      rationale: 'Missed SQL injection checks in PR review',
      proposedChange: { systemPromptDelta: 'Always verify parameterized queries.' },
      idempotencyKey: 'security-checklist-v1',
    });

    const deduplicated = await repository.create({
      targetType: EvalTargetType.AGENT_PROMPT,
      targetName: 'Code Reviewer',
      title: 'Duplicate ignored',
      idempotencyKey: 'security-checklist-v1',
    });
    expect(deduplicated.id).toBe(first.id);
    expect(deduplicated.title).toBe('Tighten Security Review Checklist');

    const second = await repository.create({
      targetType: EvalTargetType.SKILL,
      targetName: 'deploy-check',
      title: 'Check TLS certificates',
      rationale: 'Second iteration',
      proposedChange: { content: 'Check TLS certificates.' },
    });

    expect(new Set([first.id, second.id]).size).toBe(2);
    const fetched = await repository.findById(second.id);
    expect(fetched?.rationale).toBe('Second iteration');
    expect(fetched?.status).toBe(EvalProposalStatus.PENDING);

    const updated = await repository.updateStatus(first.id, EvalProposalStatus.APPLIED);
    expect(updated.status).toBe(EvalProposalStatus.APPLIED);

    await expect(repository.updateStatus(first.id, EvalProposalStatus.REJECTED, EvalProposalStatus.PENDING)).rejects.toBeInstanceOf(ConflictException);

    const pendingOnly = await repository.findAll({ status: EvalProposalStatus.PENDING });
    expect(pendingOnly.map((item) => item.id)).toEqual([second.id]);

    const appliedOnly = await repository.findAll({ status: EvalProposalStatus.APPLIED });
    expect(appliedOnly.map((item) => item.id)).toEqual([first.id]);
  });

  test('CreateEvalProposalUseCase persists safe proposals and rejects forged server-owned provenance', async () => {
    const useCase = new CreateEvalProposalUseCase(repository);

    const created = await useCase.execute({
      targetType: EvalTargetType.AGENT_PROMPT,
      title: 'Verify parameterized queries',
      rationale: 'Prevent SQL injection',
    });
    expect(created.status).toBe(EvalProposalStatus.PENDING);
    expect((await repository.findById(created.id))?.title).toBe('Verify parameterized queries');

    await expect(
      useCase.execute({
        targetType: EvalTargetType.AGENT_PROMPT,
        title: 'Forged compensation',
        metadata: { compensationEffectId: 'effect-1' },
      }),
    ).rejects.toThrow(/Compensation provenance is server-owned/);

    await expect(
      useCase.execute({
        targetType: EvalTargetType.AGENT_PROMPT,
        title: 'Forged learning signal',
        metadata: { learningSignalId: 'sig-1' },
      }),
    ).rejects.toThrow(/Learning provenance is server-owned/);
  });
});
