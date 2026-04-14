import { describe, expect, it } from 'bun:test';
import { CreateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/create-command.use-case';

const loggerStub = { info: () => {} } as any;

describe('CreateCommandUseCase', () => {
  it('creates a command with agent relation and publishes event', async () => {
    let savedData: any;
    let publishedEvent: string | undefined;

    const useCase = new CreateCommandUseCase(
      loggerStub,
      {
        create: async (data: any) => {
          savedData = data;
          return { ...data, id: 'cmd-1' };
        },
      } as any,
      {
        publish: (event: string) => {
          publishedEvent = event;
        },
      } as any,
    );

    const result = await useCase.execute({
      name: 'Test',
      description: 'A test command',
      agentId: 'agent-1',
    });

    expect(savedData.agent.id).toBe('agent-1');
    expect(savedData.name).toBe('Test');
    expect(result.id).toBe('cmd-1');
    expect(publishedEvent).toBe('command.created');
  });
});
