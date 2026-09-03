import { Injectable } from '@nestjs/common';
import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';
import { resolveUserShell } from '@/server/shared/helpers/resolve-user-shell.helper';
import { TerminalPtyContract, type TerminalPtyHandle } from '../../domain/contracts/terminal-pty.contract';

const loadBunPty = lazyModule(() => import('bun-pty'));

@Injectable()
export class BunPtyAdapter extends TerminalPtyContract {
  async spawn(options: { cols: number; rows: number; cwd: string; shell: string; args?: string[]; env: Record<string, string> }): Promise<TerminalPtyHandle> {
    const { spawn } = await loadBunPty();
    // Fall back to the OS default shell (zsh/bash/PowerShell) rather than a
    // hardcoded /bin/zsh, which would fail on Linux and Windows.
    const shell = options.shell || resolveUserShell().shell;
    const proc = spawn(shell, options.args ?? [], {
      name: 'xterm-256color',
      cols: options.cols,
      rows: options.rows,
      cwd: options.cwd,
      env: options.env,
    });

    return {
      pid: proc.pid,
      write: (data) => proc.write(data),
      resize: (cols, rows) => proc.resize(cols, rows),
      kill: () => proc.kill(),
      onData: (handler) => proc.onData(handler),
      onExit: (handler) => proc.onExit(handler),
    };
  }
}
