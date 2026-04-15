import type { Result } from '@/server/shared/helpers/result.helper';
import type { TerminalResize, TerminalSession } from '../types/terminal.types';

export abstract class TerminalServiceContract {
  abstract create(options: {
    cols: number;
    rows: number;
    cwd: string;
  }): Promise<Result<TerminalSession>>;
  abstract write(sessionId: string, data: string): Promise<Result<void>>;
  abstract resize(sessionId: string, size: TerminalResize): Promise<Result<void>>;
  abstract onData(sessionId: string, callback: (data: string) => void): Promise<Result<void>>;
  abstract offData(sessionId: string, callback: (data: string) => void): Promise<Result<void>>;
  abstract get(sessionId: string): Promise<Result<TerminalSession>>;
  abstract list(): Promise<Result<TerminalSession[]>>;
  abstract destroy(sessionId: string): Promise<Result<void>>;
  abstract destroyAll(): Promise<Result<void>>;
}
