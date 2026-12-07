import { ChildProcess } from 'node:child_process';

export interface ExecFileOptions {
  stdin?: string;
  timeout?: number;
  abortSignal?: AbortSignal;
  maxBuffer?: number;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  shell?: boolean | string;
}

export interface ExecFileResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
}

export const ExecFileErrorCode = {
  Abort: 'ABORT_ERR',
  Timeout: 'ETIMEDOUT',
  MaxBuffer: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
} as const;

export type ExecFileErrorCode = (typeof ExecFileErrorCode)[keyof typeof ExecFileErrorCode];

export type ExecFileError = Error & {
  code: ExecFileErrorCode;
  stdout: string;
  stderr: string;
};

export type OutputBuffer = {
  stdout: Buffer[];
  stderr: Buffer[];
  stdoutBytes: number;
  stderrBytes: number;
};

export type ExecContext = {
  child: ChildProcess;
  output: OutputBuffer;
  maxBuffer: number;
  settled: boolean;
  timeoutId?: NodeJS.Timeout;
  abortHandler?: () => void;
};

export const DEFAULT_MAX_BUFFER = 1024 * 1024;
