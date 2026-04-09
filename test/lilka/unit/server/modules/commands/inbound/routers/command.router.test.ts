import { describe, expect, it } from 'bun:test';
import { CommandRouter } from '@/server/modules/lilka/commands/inbound/routers/command.router';

describe('CommandRouter', () => {
  it('delegates queryCommands to service', async () => {
    const commands = [{ id: '1', name: 'Test' }] as any[];

    const router = new CommandRouter({
      queryCommands: async () => commands,
    } as any);

    const result = await router.queryCommands();
    expect(result).toEqual(commands);
  });
});
