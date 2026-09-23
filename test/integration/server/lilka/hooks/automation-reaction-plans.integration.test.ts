import { describe, expect, it } from 'bun:test';
import { type AutomationKind, AutomationReactionPlans } from '@/server/lilka/triggers/domain/services/automation-reaction-plans';

const kinds: AutomationKind[] = ['conversation-title', 'memory-extraction', 'self-improvement', 'chronicle', 'activity', 'schedule'];
describe('automation reaction plans', () => {
  for (const kind of kinds)
    it(`dispatches ${kind} manually with visible scope and provenance`, async () => {
      const sent: unknown[] = [];
      const service = new AutomationReactionPlans(async (i) => {
        sent.push(i);
      });
      const result = await service.run(
        {
          kind,
          target: kind === 'chronicle' ? 'agency-tool' : 'agent',
          ownerType: 'project',
          ownerId: 'p1',
          trigger: { kind: 'manual', id: `manual:${kind}` },
          actionId: `action:${kind}`,
        },
        'run1',
      );
      expect(result).toEqual({ status: 'dispatched', provenance: { scope: 'project:p1', trigger: { kind: 'manual', id: `manual:${kind}` } } });
      expect(sent).toHaveLength(1);
    });
  for (const kind of kinds)
    it(`dispatches ${kind} from a schedule or condition`, async () => {
      const sent: unknown[] = [];
      const service = new AutomationReactionPlans(async (i) => {
        sent.push(i);
      });
      await service.run(
        {
          kind,
          target: 'tool',
          ownerType: 'user',
          ownerId: 'u1',
          trigger: { kind: kind === 'schedule' ? 'schedule' : 'condition', id: `trigger:${kind}` },
          actionId: `action:${kind}`,
        },
        'run1',
      );
      expect(sent[0]).toMatchObject({ id: `run1:action:${kind}`, plan: { ownerType: 'user', ownerId: 'u1' } });
    });
  it('records dispatch failure without throwing into the completed run', async () => {
    const service = new AutomationReactionPlans(async () => {
      throw new Error('REACTION_SEND_FAILED');
    });
    expect(
      await service.run(
        { kind: 'activity', target: 'tool', ownerType: 'agent', ownerId: 'a1', trigger: { kind: 'condition', id: 'after-model' }, actionId: 'activity' },
        'completed-run',
      ),
    ).toMatchObject({ status: 'failed', errorCode: 'REACTION_SEND_FAILED' });
  });
  it('uses stable identity so retry can deduplicate', async () => {
    const ids: string[] = [];
    const service = new AutomationReactionPlans(async (i) => {
      ids.push(i.id);
    });
    const plan = {
      kind: 'memory-extraction' as const,
      target: 'agent' as const,
      ownerType: 'project' as const,
      ownerId: 'p1',
      trigger: { kind: 'condition' as const, id: 'turn.after' },
      actionId: 'extract',
    };
    await service.run(plan, 'run1');
    await service.run(plan, 'run1');
    expect(ids).toEqual(['run1:extract', 'run1:extract']);
  });
});
