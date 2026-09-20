import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { ImprovementProposalRepository } from '@/server/lilka/improvements/domain/repositories/improvement-proposal.repository';
import { ImprovementProposalApplierService } from '@/server/lilka/improvements/domain/services/improvement-proposal-applier.service';
import { improvementTargetVersion } from '@/server/lilka/improvements/domain/services/improvement-target-version';
import { ApplyImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/apply-improvement-proposal.use-case';
import { CreateImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/create-improvement-proposal.use-case';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

describe('COMP-13/14 reviewed effective instructions', () => {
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
