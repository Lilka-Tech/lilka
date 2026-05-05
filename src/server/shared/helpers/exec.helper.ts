import { spawn } from 'node:child_process';

export interface ExecFileOptions {
  timeout?: number;
  abortSignal?: AbortSignal;
  maxBuffer?: number;
  cwd?: string;
  env?: Record<string, string | undefined>;
  shell?: boolean | string;
}

export interface ExecFileResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: string | null;
}

export class ExecHelper {
  static async execFile(command: string, args: string[] = [], options: ExecFileOptions = {}): Promise<ExecFileResult> {
    return new Promise((resolve, reject) => {
      if (options.abortSignal?.aborted) {
        const err = new Error('The operation was aborted');
        Object.assign(err, { code: 'ABORT_ERR', stdout: '', stderr: '' });
        reject(err);
        return;
      }

      const child = spawn(command, args, {
        shell: options.shell ?? false,
        cwd: options.cwd,
        env: options.env,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';
      let timedOut = false;
      let bufferExceeded = false;
      let aborted = false;
      let settled = false;
      let timeoutId: ReturnType<typeof setTimeout> | null = null;
      let abortHandler: (() => void) | null = null;
      const maxBuffer = options.maxBuffer ?? 1024 * 1024;

      const killProcessTree = (signal: NodeJS.Signals) => {
        if (!child.pid) return;
        try {
          if (process.platform !== 'win32') {
            process.kill(-child.pid, signal);
            return;
          }
        } catch (error: unknown) {
          if ((error as NodeJS.ErrnoException).code === 'ESRCH') return;
        }
        child.kill(signal);
      };

      const onStdout = (data: Buffer) => {
        stdout += data.toString('utf8');
        if (stdout.length > maxBuffer) {
          bufferExceeded = true;
          killProcessTree('SIGKILL');
        }
      };

      const onStderr = (data: Buffer) => {
        stderr += data.toString('utf8');
        if (stderr.length > maxBuffer) {
          bufferExceeded = true;
          killProcessTree('SIGKILL');
        }
      };

      const cleanup = () => {
        if (timeoutId) clearTimeout(timeoutId);
        if (abortHandler && options.abortSignal) options.abortSignal.removeEventListener('abort', abortHandler);
        child.stdout.off('data', onStdout);
        child.stderr.off('data', onStderr);
      };

      const rejectWithProcessError = (message: string, code: string) => {
        const err = new Error(message);
        Object.assign(err, { code, stdout, stderr });
        reject(err);
      };

      child.stdout.on('data', onStdout);
      child.stderr.on('data', onStderr);

      if (options.timeout && options.timeout > 0) {
        timeoutId = setTimeout(() => {
          timedOut = true;
          killProcessTree('SIGKILL');
        }, options.timeout);
      }

      if (options.abortSignal) {
        if (options.abortSignal.aborted) {
          aborted = true;
          killProcessTree('SIGKILL');
        } else {
          abortHandler = () => {
            aborted = true;
            killProcessTree('SIGKILL');
          };
          options.abortSignal.addEventListener('abort', abortHandler, { once: true });
        }
      }

      child.once('error', (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      });

      child.once('exit', (code, signal) => {
        if (settled) return;
        settled = true;
        cleanup();

        if (timedOut) {
          rejectWithProcessError(`Process timed out after ${options.timeout}ms`, 'ETIMEDOUT');
          return;
        }

        if (aborted) {
          rejectWithProcessError('The operation was aborted', 'ABORT_ERR');
          return;
        }

        if (bufferExceeded) {
          rejectWithProcessError(`Process output exceeded ${maxBuffer} bytes`, 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER');
          return;
        }

        resolve({ stdout, stderr, exitCode: code, signal });
      });
    });
  }
}
