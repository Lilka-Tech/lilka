import { describe, expect, it } from 'bun:test';
import { ShellCommandsToolsProvider } from '@/server/lilka/tools/outbound/tools/system/bash/shell-commands.tools';

function makeProvider() {
  const commands: string[] = [];
  const provider = new ShellCommandsToolsProvider({
    execute: async ({ command }: { command: string }) => {
      commands.push(command);
      return { output: 'ok', exitCode: 0, timedOut: false };
    },
  } as any);
  return { provider, commands };
}

describe('ShellCommandsToolsProvider', () => {
  it('exposes a group of common shell commands under the shell group', () => {
    const { provider } = makeProvider();
    const tools = provider.build();
    for (const name of [
      'shell_print_work_directory',
      'shell_ls',
      'shell_cat',
      'shell_head',
      'shell_tail',
      'shell_grep',
      'shell_find',
      'shell_wc',
      'shell_which',
      'shell_echo',
    ]) {
      expect(tools[name]).toBeDefined();
      expect(tools[name]?.group).toBe('shell');
    }
  });

  it('composes pwd with no arguments', async () => {
    const { provider, commands } = makeProvider();
    const result = await provider.build().shell_print_work_directory.execute?.({});
    expect(commands[0]).toBe('pwd');
    expect(result).toEqual({ output: 'ok', exitCode: 0, signal: null, timedOut: false });
  });

  it('composes ls flags and quotes the path', async () => {
    const { provider, commands } = makeProvider();
    await provider.build().shell_ls.execute?.({ path: 'src/a b', all: true, long: true });
    expect(commands[0]).toBe("ls -la 'src/a b'");
  });

  it('quotes cat paths, including embedded single quotes, to prevent injection', async () => {
    const { provider, commands } = makeProvider();
    await provider.build().shell_cat.execute?.({ paths: ['a.txt', "b'; rm -rf /.txt"] });
    // The malicious quote is escaped, so it stays a single literal argument.
    expect(commands[0]).toBe(`cat 'a.txt' 'b'\\''; rm -rf /.txt'`);
  });

  it('uses fixed-string grep by default and switches flags for regex/ignore-case', async () => {
    const { provider, commands } = makeProvider();
    await provider.build().shell_grep.execute?.({ pattern: 'TODO(x)' });
    expect(commands[0]).toBe("grep -rnF -- 'TODO(x)' .");
    await provider.build().shell_grep.execute?.({ pattern: 'a.*b', regex: true, ignoreCase: true, path: 'src' });
    expect(commands[1]).toBe("grep -rniE -- 'a.*b' 'src'");
  });

  it('clamps head/tail line counts to at least 1', async () => {
    const { provider, commands } = makeProvider();
    await provider.build().shell_head.execute?.({ path: 'f.txt', lines: 0 });
    await provider.build().shell_tail.execute?.({ path: 'f.txt' });
    expect(commands[0]).toBe("head -n 1 'f.txt'");
    expect(commands[1]).toBe("tail -n 10 'f.txt'");
  });
});
