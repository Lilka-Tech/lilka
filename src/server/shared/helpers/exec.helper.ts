import { spawn, type ChildProcess } from 'node:child_process';
import { ExecFileOptions, ExecFileResult, ExecFileErrorCode, ExecContext, DEFAULT_MAX_BUFFER, OutputBuffer, ExecFileError } from '../types/exec-file.type';
import { StreamType } from '../enums/system/stream-type.enum';

export class ExecHelper {
  static execFile(
    command: string,
    args: string[] = [],
    options: ExecFileOptions = {},
  ): Promise<ExecFileResult> {
    this.throwIfAlreadyAborted(options.abortSignal);

    return new Promise((resolve, reject) => {
      const context = this.createContext(command, args, options);

      const rejectWithError = (code: ExecFileErrorCode, message: string): void => {
        this.finish(context, options, () => {
          reject(this.createError(code, message, context.output));
        });
      };

      const killAndReject = (code: ExecFileErrorCode, message: string): void => {
        this.kill(context.child);
        rejectWithError(code, message);
      };

      this.bindOutputHandlers(context, killAndReject);
      this.bindProcessHandlers(context, options, resolve, reject);
      this.bindAbortHandler(context, options, killAndReject);
      this.bindTimeoutHandler(context, options, killAndReject);
    });
  }

  private static createContext(
    command: string,
    args: string[],
    options: ExecFileOptions,
  ): ExecContext {
    return {
      child: this.spawn(command, args, options),
      output: this.createOutputBuffer(),
      maxBuffer: options.maxBuffer ?? DEFAULT_MAX_BUFFER,
      settled: false,
    };
  }

  private static spawn(
    command: string,
    args: string[],
    options: ExecFileOptions,
  ): ChildProcess {
    return spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      shell: options.shell ?? false,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  }

  private static bindOutputHandlers(
    context: ExecContext,
    onFailure: (code: ExecFileErrorCode, message: string) => void,
  ): void {
    context.child.stdout?.on('data', (chunk: Buffer) => {
      this.collectOutput(StreamType.STDOUT, chunk, context.output);

      if (context.output.stdoutBytes > context.maxBuffer) {
        onFailure(
          ExecFileErrorCode.MaxBuffer,
          `stdout exceeded ${context.maxBuffer} bytes`,
        );
      }
    });

    context.child.stderr?.on('data', (chunk: Buffer) => {
      this.collectOutput(StreamType.STDERR, chunk, context.output);

      if (context.output.stderrBytes > context.maxBuffer) {
        onFailure(
          ExecFileErrorCode.MaxBuffer,
          `stderr exceeded ${context.maxBuffer} bytes`,
        );
      }
    });
  }

  private static bindProcessHandlers(
    context: ExecContext,
    options: ExecFileOptions,
    resolve: (result: ExecFileResult) => void,
    reject: (error: unknown) => void,
  ): void {
    context.child.once('error', (error) => {
      this.finish(context, options, () => reject(error));
    });

    context.child.once('exit', (exitCode, signal) => {
      this.finish(context, options, () => {
        resolve({
          stdout: this.readOutput(context.output.stdout),
          stderr: this.readOutput(context.output.stderr),
          exitCode,
          signal,
        });
      });
    });
  }

  private static bindAbortHandler(
    context: ExecContext,
    options: ExecFileOptions,
    onFailure: (code: ExecFileErrorCode, message: string) => void,
  ): void {
    options.abortSignal?.addEventListener(
      'abort',
      () => {
        onFailure(ExecFileErrorCode.Abort, 'The operation was aborted');
      },
      { once: true },
    );
  }

  private static bindTimeoutHandler(
    context: ExecContext,
    options: ExecFileOptions,
    onFailure: (code: ExecFileErrorCode, message: string) => void,
  ): void {
    if (!options.timeout || options.timeout <= 0) return;

    context.timeoutId = setTimeout(() => {
      onFailure(
        ExecFileErrorCode.Timeout,
        `Process timed out after ${options.timeout}ms`,
      );
    }, options.timeout);
  }

  private static finish(
    context: ExecContext,
    options: ExecFileOptions,
    callback: () => void,
  ): void {
    if (context.settled) return;

    context.settled = true;
    this.cleanup(context, options);
    callback();
  }

  private static cleanup(context: ExecContext, options: ExecFileOptions): void {
    if (context.timeoutId) {
      clearTimeout(context.timeoutId);
    }

    options.abortSignal?.removeEventListener('abort', () => {});
    context.child.stdout?.removeAllListeners('data');
    context.child.stderr?.removeAllListeners('data');
  }

  private static collectOutput(
    stream: StreamType,
    chunk: Buffer,
    output: OutputBuffer,
  ): void {
    output[stream].push(chunk);

    if (stream === StreamType.STDOUT) {
      output.stdoutBytes += chunk.byteLength;
      return;
    }

    output.stderrBytes += chunk.byteLength;
  }

  private static createOutputBuffer(): OutputBuffer {
    return {
      stdout: [],
      stderr: [],
      stdoutBytes: 0,
      stderrBytes: 0,
    };
  }

  private static kill(child: ChildProcess): void {
    if (!child.pid || child.killed) return;

    if (process.platform === 'win32') {
      child.kill('SIGKILL');
      return;
    }

    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      child.kill('SIGKILL');
    }
  }

  private static throwIfAlreadyAborted(abortSignal?: AbortSignal): void {
    if (!abortSignal?.aborted) return;

    throw this.createError(
      ExecFileErrorCode.Abort,
      'The operation was aborted',
      this.createOutputBuffer(),
    );
  }

  private static createError(
    code: ExecFileErrorCode,
    message: string,
    output: OutputBuffer,
  ): ExecFileError {
    const error = new Error(message) as ExecFileError;

    error.code = code;
    error.stdout = this.readOutput(output.stdout);
    error.stderr = this.readOutput(output.stderr);

    return error;
  }

  private static readOutput(chunks: Buffer[]): string {
    return Buffer.concat(chunks).toString('utf8');
  }
}