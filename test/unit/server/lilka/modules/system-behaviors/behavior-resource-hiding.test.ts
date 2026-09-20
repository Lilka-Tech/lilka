import { describe, expect, it } from 'bun:test';
import { AgencyRouter } from '@/server/lilka/agencies/inbound/routers/agency.router';
import { AgentRouter } from '@/server/lilka/agents/inbound/routers/agent.router';
import { TriggerRouter } from '@/server/lilka/triggers/inbound/routers/trigger.router';

describe('behavior-owned resources are hidden from list endpoints', () => {
  it('agent router filters agents carrying a behaviorKey marker', async () => {
    const router = Object.create(AgentRouter.prototype);
    router.logger = { info() {} };
    router.queryAgentsUseCase = {
      execute: async () => [
        { id: 'user-agent', name: 'User Agent', type: 'internal', description: '', behaviorKey: null },
        { id: 'behavior-agent', name: 'Memory Manager', type: 'system', description: '', behaviorKey: 'memory-extraction' },
      ],
    };
    const byProject = await router.queryAgentsByProject({ projectId: 'p1' });
    const global = await router.queryAgents();
    for (const list of [byProject, global]) {
      const ids = list.map((agent: { id: string }) => agent.id);
      expect(ids).toContain('user-agent');
      expect(ids).not.toContain('behavior-agent');
    }
  });

  it('agency router filters agencies carrying a behaviorKey marker', async () => {
    const router = Object.create(AgencyRouter.prototype);
    router.logger = { info() {} };
    router.queryAgenciesUseCase = {
      execute: async () => [
        { id: 'user-agency', name: 'Delivery', behaviorKey: null },
        { id: 'behavior-agency', name: 'Chronicle Curation', behaviorKey: 'chronicle' },
      ],
    };
    const byProject = await router.queryAgenciesByProject({ projectId: 'p1' });
    const global = await router.queryAgencies();
    for (const list of [byProject, global]) {
      const ids = list.map((agency: { id: string }) => agency.id);
      expect(ids).toContain('user-agency');
      expect(ids).not.toContain('behavior-agency');
    }
  });

  it('trigger router filters behavior-owned and history triggers', async () => {
    const router = Object.create(TriggerRouter.prototype);
    router.logger = { debug() {} };
    router.queryTriggersUseCase = {
      execute: async () => [
        { id: 'user-trigger', type: 'cron', name: 'Nightly', isActive: true, projectId: 'p1', behaviorKey: null, historySettingId: null },
        {
          id: 'behavior-trigger',
          type: 'cron',
          name: 'Chronicle Curation (daily)',
          isActive: false,
          projectId: 'p1',
          behaviorKey: 'chronicle',
          historySettingId: null,
        },
        { id: 'history-trigger', type: 'cron', name: 'History', isActive: false, projectId: 'p1', behaviorKey: null, historySettingId: 'hist-1' },
      ],
    };
    const result = await router.queryTriggers({ projectId: 'p1' });
    const ids = result.map((trigger: { id: string }) => trigger.id);
    expect(ids).toContain('user-trigger');
    expect(ids).not.toContain('behavior-trigger');
    expect(ids).not.toContain('history-trigger');
  });
});
