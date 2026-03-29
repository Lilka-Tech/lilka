import { describe, expect, it } from 'bun:test';
import { AgentService } from '@/server/modules/agents/domain/services/agent.service';

describe('AgentService', () => {
  it('queries agents with full relations', async () => {
    let capturedArgs: any;

    const repositoryMock = {
      find: async (args: any) => {
        capturedArgs = args;
        return [];
      },
      findOne: async () => null,
      save: async (data: any) => data,
      update: async () => {},
      delete: async () => ({ affected: 0 }),
      manager: { getRepository: () => ({ findByIds: async () => [] }) },
    };

    const service = new AgentService(
      repositoryMock as any,
      {
        updateToolPermissions: async () => {},
        createToolPermissions: async () => {},
        resolveSkills: async () => [],
      } as any,
      {
        generateStream: async function* () {
          yield { type: 'text-delta', textDelta: '' } as any;
          return '';
        },
      } as any,
    );

    await service.queryAgents();

    expect(capturedArgs.relations).toContain('model');
    expect(capturedArgs.relations).toContain('toolPermissions.tool');
    expect(capturedArgs.relations).toContain('skills');
  });
});
