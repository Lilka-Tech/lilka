import { describe, expect, it } from 'bun:test';
import { CommandService } from '@/server/modules/commands/domain/services/command.service';

describe('CommandService', () => {
  it('queries commands with agent relation', async () => {
    let capturedArgs: any;

    const service = new CommandService(
      {
        find: async (args: any) => {
          capturedArgs = args;
          return [];
        },
        findOne: async () => null,
        create: (data: any) => data,
        save: async (data: any) => data,
        update: async () => {},
        delete: async () => ({ affected: 0 }),
      } as any,
      {
        generateStream: async function* () {
          yield { type: 'text-delta', textDelta: '' } as any;
          return '';
        },
      } as any,
      { createExecution: async () => ({}) } as any,
    );

    await service.queryCommands();
    expect(capturedArgs.relations).toContain('agent');
  });

  it('creates command with agent relation', async () => {
    let savedData: any;

    const service = new CommandService(
      {
        find: async () => [],
        findOne: async () => null,
        create: (data: any) => data,
        save: async (data: any) => {
          savedData = data;
          return { ...data, id: 'cmd-1' };
        },
        update: async () => {},
        delete: async () => ({ affected: 0 }),
      } as any,
      {
        generateStream: async function* () {
          yield { type: 'text-delta', textDelta: '' } as any;
          return '';
        },
      } as any,
      { createExecution: async () => ({}) } as any,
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
