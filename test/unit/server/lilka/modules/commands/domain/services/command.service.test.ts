import { describe, expect, it } from 'bun:test';
import { CommandService } from '@/server/lilka/commands/domain/services/command.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('CommandService', () => {
  it('queries commands with agent relation', async () => {
    const service = new CommandService(
      createPinoLoggerMock() as any,
      {
        findAll: async () => [],
      } as any,
      { publish: () => {} } as any,
    );

    const commands = await service.queryCommands();
    expect(commands).toEqual([]);
  });

  it('creates command with agent relation', async () => {
    let savedData: any;

    const service = new CommandService(
      createPinoLoggerMock() as any,
      {
        create: async (data: any) => {
          savedData = data;
          return { ...data, id: 'cmd-1' };
        },
      } as any,
      { publish: () => {} } as any,
    );

    await service.createCommand({
      name: 'Test',
      description: 'A test command',
      agentId: 'agent-1',
    });

    expect(savedData.agent.id).toBe('agent-1');
    expect(savedData.name).toBe('Test');
  });
});
