import { describe, expect, it } from 'bun:test';
import { CommandTaskValidationService } from '@/server/lilka/tasks/domain/services/command-task-validation.service';

const valid = { projectId: 'project-a', commandId: 'command-a', agentId: 'agent-a' };
function fixture(available = { project: true, command: true, agent: true }) {
  const queries: unknown[] = [];
  const repository = (exists: boolean) =>
    ({
      findOne: async (query: unknown) => {
        queries.push(query);
        return exists ? { id: 'found' } : null;
      },
    }) as never;
  return { queries, service: new CommandTaskValidationService(repository(available.project), repository(available.command), repository(available.agent)) };
}

describe('Command task ownership', () => {
  it('requires all three identities, including a command deleted with SET NULL', async () => {
    for (const key of ['projectId', 'commandId', 'agentId'] as const) {
      const { service, queries } = fixture();
      await expect(service.validate({ ...valid, [key]: null })).rejects.toThrow('exigem projectId, commandId e agentId');
      expect(queries).toHaveLength(0);
    }
  });

  it('queries command and agent inside the task project without a global fallback', async () => {
    const { service, queries } = fixture();
    await service.validate(valid);
    expect(queries).toEqual([
      { where: { id: 'project-a' } },
      { where: { id: 'command-a', projectId: 'project-a' } },
      { where: { id: 'agent-a', scopeProjectId: 'project-a' } },
    ]);
  });

  it('rejects missing project, cross-project command and cross-project executor', async () => {
    for (const [missing, message] of [
      ['project', 'Projeto'],
      ['command', 'Comando'],
      ['agent', 'Agente executor'],
    ] as const) {
      const { service } = fixture({ project: true, command: true, agent: true, [missing]: false });
      await expect(service.validate(valid)).rejects.toThrow(message);
    }
  });
});
