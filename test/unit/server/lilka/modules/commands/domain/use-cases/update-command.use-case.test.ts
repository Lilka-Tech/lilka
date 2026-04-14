import { describe, expect, it } from 'bun:test';
import { QueryCommandByIdUseCase } from '@/server/lilka/commands/domain/use-cases/query-command-by-id.use-case';
import { UpdateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/update-command.use-case';

const loggerStub = { info: () => {} } as any;

describe('UpdateCommandUseCase', () => {
  it('updates a command and publishes event', async () => {
    let updatedId: string | undefined;
    let publishedEvent: string | undefined;

    const repository = {
      update: async (id: string) => {
        updatedId = id;
      },
      findById: async (id: string) => ({ id, name: 'updated' }),
    } as any;

    const queryByIdUseCase = new QueryCommandByIdUseCase(loggerStub, repository);

    const useCase = new UpdateCommandUseCase(
      loggerStub,
      repository,
      {
        publish: (event: string) => {
          publishedEvent = event;
        },
      } as any,
      queryByIdUseCase,
    );

    const result = await useCase.execute({ id: 'cmd-1', name: 'new' });
    expect(updatedId).toBe('cmd-1');
    expect(result?.id).toBe('cmd-1');
    expect(publishedEvent).toBe('command.updated');
  });

  it('does not publish when command not found', async () => {
    let publishedEvent: string | undefined;

    const repository = {
      update: async () => {},
      findById: async () => null,
    } as any;

    const queryByIdUseCase = new QueryCommandByIdUseCase(loggerStub, repository);

    const useCase = new UpdateCommandUseCase(
      loggerStub,
      repository,
      {
        publish: (event: string) => {
          publishedEvent = event;
        },
      } as any,
      queryByIdUseCase,
    );

    const result = await useCase.execute({ id: 'missing', name: 'x' });
    expect(result).toBeNull();
    expect(publishedEvent).toBeUndefined();
  });
});
