import { describe, expect, it } from 'bun:test';
import { ShellToolsProvider } from '@/server/lilka/tools/outbound/tools/system/bash/shell.tools';

describe('ShellToolsProvider RTK filter', () => {
  it('prefixes the command when RTK is enabled without changing the public schema', async () => {
    let receivedCommand = '';
    const provider = new ShellToolsProvider({
      execute: async ({ command }: { command: string }) => {
        receivedCommand = command;
        return { output: 'filtered', exitCode: 0, timedOut: false };
      },
    } as any);

    const tool = provider.build().run_shell;
    const result = await tool.execute?.({ command: 'git status', useRtk: true });

    expect(receivedCommand).toBe('rtk git status');
    expect(result).toEqual({ output: 'filtered', exitCode: 0, signal: null, timedOut: false });
    expect((tool.parametersSchema.properties as Record<string, unknown>).useRtk).toBeUndefined();
  });

  it('keeps the original command when RTK is disabled', async () => {
    let receivedCommand = '';
    const provider = new ShellToolsProvider({
      execute: async ({ command }: { command: string }) => {
        receivedCommand = command;
        return { output: 'raw', exitCode: 0, timedOut: false };
      },
    } as any);

    await provider.build().run_shell.execute?.({ command: 'git status' });

    expect(receivedCommand).toBe('git status');
  });
});
