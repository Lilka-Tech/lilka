import { type ChildProcess, spawn } from 'node:child_process';
import { StreamType } from '../enums/system/stream-type.enum';
import { DEFAULT_MAX_BUFFER, ExecContext, ExecFileError, ExecFileErrorCode, ExecFileOptions, ExecFileResult, OutputBuffer } from '../types/exec-file.type';

export class ExecHelper {
  static execFile(command: string, args: string[] = [], options: ExecFileOptions = {}): Promise<ExecFileResult> {
    ExecHelper.throwIfAlreadyAborted(options.abortSignal);

    return new Promise((resolve, reject) => {
      const context = ExecHelper.createContext(command, args, options);

      const rejectWithError = (code: ExecFileErrorCode, message: string): void => {
        ExecHelper.finish(context, options, () => {
          reject(ExecHelper.createError(code, message, context.output));
        });
      };

      const killAndReject = (code: ExecFileErrorCode, message: string): void => {
        ExecHelper.kill(context.child);
        rejectWithError(code, message);
      };

      ExecHelper.bindOutputHandlers(context, killAndReject);
      ExecHelper.bindProcessHandlers(context, options, resolve, reject);
      ExecHelper.bindAbortHandler(context, options, killAndReject);
      ExecHelper.bindTimeoutHandler(context, options, killAndReject);
      if (options.stdin !== undefined) {
        context.child.stdin?.on('error', (error: NodeJS.ErrnoException) => {
          if (error.code !== 'EPIPE') killAndReject(ExecFileErrorCode.Abort, `stdin failed: ${error.message}`);
        });
        context.child.stdin?.end(options.stdin);
      }
    });
  }

  private static createContext(command: string, args: string[], options: ExecFileOptions): ExecContext {
    return {
      child: ExecHelper.spawn(command, args, options),
      output: ExecHelper.createOutputBuffer(),
      maxBuffer: options.maxBuffer ?? DEFAULT_MAX_BUFFER,
      settled: false,
    };
  }

  private static spawn(command: string, args: string[], options: ExecFileOptions): ChildProcess {
    return spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      shell: options.shell ?? false,
      detached: process.platform !== 'win32',
      stdio: [options.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
  }

  private static bindOutputHandlers(context: ExecContext, onFailure: (code: ExecFileErrorCode, message: string) => void): void {
    context.child.stdout?.on('data', (chunk: Buffer) => {
      ExecHelper.collectOutput(StreamType.STDOUT, chunk, context.output);

      if (context.output.stdoutBytes > context.maxBuffer) {
        onFailure(ExecFileErrorCode.MaxBuffer, `stdout exceeded ${context.maxBuffer} bytes`);
      }
    });

    context.child.stderr?.on('data', (chunk: Buffer) => {
      ExecHelper.collectOutput(StreamType.STDERR, chunk, context.output);

      if (context.output.stderrBytes > context.maxBuffer) {
        onFailure(ExecFileErrorCode.MaxBuffer, `stderr exceeded ${context.maxBuffer} bytes`);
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
      ExecHelper.finish(context, options, () => reject(error));
    });

    // Exit may precede the final stdout/stderr chunks. Close follows pipe drain.
    context.child.once('close', (exitCode, signal) => {
      ExecHelper.finish(context, options, () => {
        resolve({
          stdout: ExecHelper.readOutput(context.output.stdout),
          stderr: ExecHelper.readOutput(context.output.stderr),
          exitCode,
          signal,
        });
      });
    });
  }

  private static bindAbortHandler(context: ExecContext, options: ExecFileOptions, onFailure: (code: ExecFileErrorCode, message: string) => void): void {
    if (!options.abortSignal) return;
    const handler = () => onFailure(ExecFileErrorCode.Abort, 'The operation was aborted');
    context.abortHandler = handler;
    options.abortSignal.addEventListener('abort', handler, { once: true });
  }

  private static bindTimeoutHandler(context: ExecContext, options: ExecFileOptions, onFailure: (code: ExecFileErrorCode, message: string) => void): void {
    if (!options.timeout || options.timeout <= 0) return;

    context.timeoutId = setTimeout(() => {
      onFailure(ExecFileErrorCode.Timeout, `Process timed out after ${options.timeout}ms`);
    }, options.timeout);
  }

  private static finish(context: ExecContext, options: ExecFileOptions, callback: () => void): void {
    if (context.settled) return;

    context.settled = true;
    ExecHelper.cleanup(context, options);
    callback();
  }

  private static cleanup(context: ExecContext, options: ExecFileOptions): void {
    if (context.timeoutId) {
      clearTimeout(context.timeoutId);
    }

    if (context.abortHandler) {
      options.abortSignal?.removeEventListener('abort', context.abortHandler);
      context.abortHandler = undefined;
    }
    context.child.stdout?.removeAllListeners('data');
    context.child.stderr?.removeAllListeners('data');
  }

  private static collectOutput(stream: StreamType, chunk: Buffer, output: OutputBuffer): void {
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

    throw ExecHelper.createError(ExecFileErrorCode.Abort, 'The operation was aborted', ExecHelper.createOutputBuffer());
  }

  private static createError(code: ExecFileErrorCode, message: string, output: OutputBuffer): ExecFileError {
    const error = new Error(message) as ExecFileError;

    error.code = code;
    error.stdout = ExecHelper.readOutput(output.stdout);
    error.stderr = ExecHelper.readOutput(output.stderr);

    return error;
  }

  private static readOutput(chunks: Buffer[]): string {
    return Buffer.concat(chunks).toString('utf8');
  }
}
