import { describe, expect, it } from 'bun:test';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';

function createService(rows: any[] = []) {
  const repository = {
    findOne: async ({ where }: any) =>
      rows.find((row) => row.behaviorKey === where.behaviorKey && (row.projectId ?? null) === (where.projectId?._type === 'isNull' ? null : where.projectId)) ??
      null,
    create: (value: any) => ({ id: crypto.randomUUID(), ...value }),
    save: async (value: any) => {
      rows.push(value);
      return value;
    },
    update: async (id: string, value: any) =>
      Object.assign(
        rows.find((row) => row.id === id),
        value,
      ),
    delete: async (id: string) => {
      const index = rows.findIndex((row) => row.id === id);
      if (index >= 0) rows.splice(index, 1);
    },
  };
  return { service: new SystemBehaviorService(repository as never), rows };
}

describe('SystemBehaviorService', () => {
  it('exposes customizable activity phrases by default', async () => {
    const { service } = createService();
    const behaviors = await service.list();
    const behavior = behaviors.find((item) => item.key === 'streaming-status');
    expect(behavior?.enabled).toBe(true);
    expect(behavior?.prompts.connecting).toContain('Preparando o contexto');
    expect(behavior?.prompts.compacting).toContain('Compactando o contexto');
    expect(behavior?.prompts.toolCalling).toContain('{tool}');
  });

  it('applies project override over the global setting', async () => {
    const { service } = createService([
      { id: 'g', behaviorKey: 'conversation-title', projectId: null, enabled: false, prompts: { title: 'global' }, customized: true },
      { id: 'p', behaviorKey: 'conversation-title', projectId: 'project-1', enabled: true, prompts: { title: 'project' }, customized: true },
    ]);
    const behavior = await service.resolve('conversation-title', 'project-1');
    expect(behavior.enabled).toBe(true);
    expect(behavior.prompts.title).toBe('project');
    expect(behavior.hasOverride).toBe(true);
  });

  it('makes global context-compression off a hard gate over project overrides', async () => {
    const { service } = createService([
      { id: 'g', behaviorKey: 'context-compression', projectId: null, enabled: false, prompts: {}, customized: true },
      { id: 'p', behaviorKey: 'context-compression', projectId: 'project-1', enabled: true, prompts: {}, customized: true },
    ]);
    const behavior = await service.resolve('context-compression', 'project-1');
    expect(behavior.globalEnabled).toBe(false);
    expect(behavior.enabled).toBe(false);
  });

  it('restores a project to inherited global configuration', async () => {
    const { service, rows } = createService([
      { id: 'g', behaviorKey: 'conversation-title', projectId: null, enabled: true, prompts: { title: 'global' }, customized: true },
      { id: 'p', behaviorKey: 'conversation-title', projectId: 'project-1', enabled: false, prompts: { title: 'local' }, customized: true },
    ]);
    const behavior = await service.restore('conversation-title', 'project-1');
    expect(behavior.enabled).toBe(true);
    expect(behavior.prompts.title).toBe('global');
    expect(rows.some((row) => row.id === 'p')).toBe(false);
  });
});
