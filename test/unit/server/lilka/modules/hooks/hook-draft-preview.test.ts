import { describe, expect, it } from 'bun:test';
import type { HookPlanDefinition } from '@/server/lilka/hooks/application/planning';
import { HookConfigurationService } from '@/server/lilka/hooks/inbound/hook-configuration.service';

const user = '00000000-0000-4000-8000-000000000001';
const empty = '00000000-0000-0000-0000-000000000000';
const event = { boundary: 'run' as const, phase: 'before' as const };
const persisted: HookPlanDefinition = {
  id: '00000000-0000-4000-8000-000000000002',
  ownerType: 'user',
  ownerId: user,
  ...event,
  resolution: 'override',
  enabled: true,
  order: 0,
  condition: null,
  revision: 1,
  actions: [],
};

function service() {
  const subject = new HookConfigurationService({} as never);
  (subject as unknown as { repository: { listForOwner: (scope: string) => Promise<HookPlanDefinition[]> } }).repository = {
    listForOwner: async (scope) => (scope === 'user' ? [persisted] : []),
  };
  return subject;
}

describe('Hook draft simulation', () => {
  it('includes the unsaved rule and replaces the edited version without writing', async () => {
    const subject = service();
    const input = {
      owners: { user, project: empty, agent: empty },
      event,
      metadata: {},
      draft: { owner: { type: 'user' as const, id: user }, event, resolution: 'compose' as const, enabled: true, order: 0, condition: null, actions: [] },
    };
    const created = await subject.preview(user, input);
    expect(created.definitions.map((item) => item.id)).toEqual([persisted.id, 'draft']);
    const edited = await subject.preview(user, { ...input, replaceDefinitionId: persisted.id });
    expect(edited.definitions.map((item) => item.id)).toEqual([persisted.id]);
    expect(edited.resolution.mode).toBe('compose');
  });
});
