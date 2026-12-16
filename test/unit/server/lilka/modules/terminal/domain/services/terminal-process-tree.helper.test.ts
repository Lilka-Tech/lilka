import { describe, expect, it } from 'bun:test';
import { collectDescendantProcesses, parsePsProcessSnapshot } from '@/server/lilka/terminal/domain/services/terminal-process-tree.helper';

describe('terminal process tree helper', () => {
  it('parses ps metadata and command arguments including paths with spaces', () => {
    const meta = ['  100    1 Ss   /bin/zsh', '  101  100 S+   /usr/local/bin/bun', '  102  101 S+   /Applications/My App/worker', 'malformed line'].join('\n');
    const args = ['  100 -zsh', '  101 bun run dev --port 5180', '  102 /Applications/My App/worker --watch'].join('\n');

    const rows = parsePsProcessSnapshot(meta, args);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual({ pid: 100, ppid: 1, state: 'Ss', command: 'zsh', args: '-zsh' });
    expect(rows[1]).toEqual({ pid: 101, ppid: 100, state: 'S+', command: 'bun', args: 'bun run dev --port 5180' });
    expect(rows[2]).toEqual({ pid: 102, ppid: 101, state: 'S+', command: 'worker', args: '/Applications/My App/worker --watch' });
  });

  it('collects only descendant processes in depth-first tree order and guards against cycles', () => {
    const rows = [
      { pid: 1, ppid: 0, state: 'Ss', command: 'launchd', args: '/sbin/launchd' },
      { pid: 500, ppid: 1, state: 'Ss', command: 'zsh', args: '-zsh' },
      { pid: 501, ppid: 500, state: 'S+', command: 'bun', args: 'bun run start:test' },
      { pid: 502, ppid: 501, state: 'S', command: 'vite', args: 'vite --port 5180' },
      { pid: 503, ppid: 500, state: 'S', command: 'tail', args: 'tail -f app.log' },
      { pid: 999, ppid: 1, state: 'S', command: 'unrelated', args: 'unrelated' },
      // Cycle guard check
      { pid: 600, ppid: 502, state: 'S', command: 'loopA', args: 'loopA' },
      { pid: 502, ppid: 600, state: 'S', command: 'vite', args: 'vite' },
    ];

    const descendants = collectDescendantProcesses(500, rows);
    expect(descendants.map((p) => ({ pid: p.pid, command: p.command, depth: p.depth }))).toEqual([
      { pid: 501, command: 'bun', depth: 0 },
      { pid: 502, command: 'vite', depth: 1 },
      { pid: 600, command: 'loopA', depth: 2 },
      { pid: 503, command: 'tail', depth: 0 },
    ]);
  });

  it('returns an empty list when the shell has no child processes', () => {
    const rows = [{ pid: 500, ppid: 1, state: 'Ss', command: 'zsh', args: '-zsh' }];
    expect(collectDescendantProcesses(500, rows)).toEqual([]);
  });
});
