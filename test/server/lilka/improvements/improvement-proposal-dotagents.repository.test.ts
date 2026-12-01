import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { ImprovementProposalRepository } from '@/server/lilka/improvements/domain/repositories/improvement-proposal.repository';
import { CreateImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/create-improvement-proposal.use-case';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';

describe('ImprovementProposalRepository (DotAgents YAML + D5 memory decoupling)', () => {
  const prevGlobalAgents = process.env.LILKA_GLOBAL_AGENTS_DIR;
  let tempAgentsDir: string;
  let repository: ImprovementProposalRepository;

  beforeEach(() => {
    tempAgentsDir = mkdtempSync(path.join(tmpdir(), 'lilka-improvements-dotagents-'));
    process.env.LILKA_GLOBAL_AGENTS_DIR = tempAgentsDir;
    repository = new ImprovementProposalRepository();
  });

  afterEach(() => {
    if (prevGlobalAgents === undefined) delete process.env.LILKA_GLOBAL_AGENTS_DIR;
    else process.env.LILKA_GLOBAL_AGENTS_DIR = prevGlobalAgents;
    rmSync(tempAgentsDir, { recursive: true, force: true });
  });

  test('persists proposals to .agents/improvements/{slug}.yaml with _2/_3 collisions and zero UUIDs in filenames', async () => {
    const first = await repository.create({
      targetType: ImprovementTargetType.AGENT_PROMPT,
      targetName: 'Code Reviewer',
      title: 'Tighten Security Review Checklist',
      rationale: 'Missed SQL injection checks in PR review',
      proposedChange: { systemPromptDelta: 'Always verify parameterized queries.' },
    });

    const second = await repository.create({
      targetType: ImprovementTargetType.AGENT_PROMPT,
      targetName: 'Code Reviewer',
      title: 'Tighten Security Review Checklist',
      rationale: 'Second iteration',
      proposedChange: { systemPromptDelta: 'Also check SSRF.' },
    });

    const third = await repository.create({
      targetType: ImprovementTargetType.SKILL,
      targetName: 'deploy-check',
      title: 'Tighten Security Review Checklist',
      rationale: 'Third iteration',
      proposedChange: { content: 'Check TLS certificates.' },
    });

    const dir = path.join(tempAgentsDir, 'improvements');
    expect(existsSync(dir)).toBe(true);
    const files = readdirSync(dir).sort();
    expect(files).toEqual(['tighten-security-review-checklist.yaml', 'tighten-security-review-checklist_2.yaml', 'tighten-security-review-checklist_3.yaml']);

    // Ensure no UUIDs leaked into YAML filename or file body
    const uuidPattern = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
    for (const file of files) {
      expect(uuidPattern.test(file)).toBe(false);
      const raw = readFileSync(path.join(dir, file), 'utf8');
      expect(uuidPattern.test(raw)).toBe(false);
    }

    // Derived deterministic IDs are unique in memory and lookup works
    expect(new Set([first.id, second.id, third.id]).size).toBe(3);
    const fetched = await repository.findById(second.id);
    expect(fetched?.rationale).toBe('Second iteration');

    // Status and metadata updates persist atomically
    const updated = await repository.updateStatus(first.id, ImprovementProposalStatus.APPLIED);
    expect(updated.status).toBe(ImprovementProposalStatus.APPLIED);

    const withMeta = await repository.updateMetadata(second.id, { reviewedBy: 'alice' }, ImprovementProposalStatus.PENDING);
    expect(withMeta?.metadata).toEqual({ reviewedBy: 'alice' });
  });

  test('CreateImprovementProposalUseCase rejects legacy memory and memory_engine targets (D5)', async () => {
    const useCase = new CreateImprovementProposalUseCase(repository);

    await expect(
      useCase.execute({
        targetType: ImprovementTargetType.MEMORY,
        title: 'Legacy memory mutation',
      }),
    ).rejects.toThrow();

    await expect(
      useCase.execute({
        targetType: ImprovementTargetType.MEMORY_ENGINE,
        title: 'Legacy memory engine mutation',
      }),
    ).rejects.toThrow();
  });
});
