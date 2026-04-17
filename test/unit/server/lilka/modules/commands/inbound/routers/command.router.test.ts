import { describe, expect, it } from 'bun:test';
import { CommandFormatter } from '@/server/lilka/commands/inbound/formatters/command.formatter';
import { CommandRouter } from '@/server/lilka/commands/inbound/routers/command.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const commandFormatter = new CommandFormatter();

describe('CommandRouter', () => {
  it('delegates queryCommands to use-case', async () => {
    const commands = [{ id: '1', name: 'Test' }] as any[];
    const queryCommandsUseCase = { execute: async () => commands } as any;

    const router = new CommandRouter(
      createPinoLoggerMock() as any,
      queryCommandsUseCase,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      commandFormatter,
    );

    const result = await router.queryCommands();
    expect(result).toEqual(commandFormatter.toCommandListResponse(commands));
  });
});
