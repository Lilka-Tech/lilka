import { Injectable } from '@nestjs/common';
import { spawn } from 'bun-pty';
import { TerminalPtyContract, type TerminalPtyHandle } from '../../domain/contracts/terminal-pty.contract';

@Injectable()
export class BunPtyAdapter extends TerminalPtyContract {
  spawn(options: { cols: number; rows: number; cwd: string; shell: string; args?: string[]; env: Record<string, string> }): TerminalPtyHandle {
    const shell = options.shell || process.env.SHELL || '/bin/zsh';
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
