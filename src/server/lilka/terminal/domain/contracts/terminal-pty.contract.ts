import type { IDisposable, IExitEvent } from 'bun-pty';

export type TerminalPtyHandle = {
  pid: number;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
  onData(handler: (data: string) => void): IDisposable;
  onExit(handler: (event: IExitEvent) => void): IDisposable;
};

export abstract class TerminalPtyContract {
  abstract spawn(options: { cols: number; rows: number; cwd: string; shell: string; args?: string[]; env: Record<string, string> }): Promise<TerminalPtyHandle>;
}
