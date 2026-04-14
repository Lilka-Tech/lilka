import { ConsoleLogger, type LoggerService } from '@nestjs/common';

/**
 * A LoggerService implementation intended to be passed to `TRPCModule.forRoot({ logger })`.
 *
 * `TRPCModule.forRoot()` runs at module-definition time — before NestJS has
 * fully bootstrapped and before pino (or any other DI-provided logger) is
 * available. This logger therefore:
 *
 *   1. Buffers messages emitted before a real delegate is attached.
 *   2. Forwards everything to the delegate once `setDelegate()` is called
 *      (typically right after `app.useLogger(...)` in the bootstrap step).
 *
 * Until a delegate is attached it falls back to NestJS's `ConsoleLogger`
 * so logs are never silently dropped.
 */
export class DeferredTrpcLogger implements LoggerService {
  private delegate: LoggerService | null = null;
  private readonly fallback: LoggerService = new ConsoleLogger('TRPC');
  private readonly buffer: Array<() => void> = [];

  /**
   * Attach the real logger. Any messages emitted before this call are
   * flushed to the new delegate in order.
   */
  setDelegate(delegate: LoggerService): void {
    this.delegate = delegate;
    while (this.buffer.length > 0) {
      const replay = this.buffer.shift();
      if (replay) replay();
    }
  }

  log(message: unknown, ...optionalParams: unknown[]): void {
    this.dispatch((target) => target.log?.(message, ...optionalParams));
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    this.dispatch((target) => target.error?.(message, ...optionalParams));
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    this.dispatch((target) => target.warn?.(message, ...optionalParams));
  }

  debug(message: unknown, ...optionalParams: unknown[]): void {
    this.dispatch((target) => target.debug?.(message, ...optionalParams));
  }

  verbose(message: unknown, ...optionalParams: unknown[]): void {
    this.dispatch((target) => target.verbose?.(message, ...optionalParams));
  }

  fatal(message: unknown, ...optionalParams: unknown[]): void {
    this.dispatch((target) => {
      if (typeof target.fatal === 'function') {
        target.fatal(message, ...optionalParams);
      } else {
        target.error?.(message, ...optionalParams);
      }
    });
  }

  setLogLevels?(levels: Parameters<NonNullable<LoggerService['setLogLevels']>>[0]): void {
    this.delegate?.setLogLevels?.(levels);
    this.fallback.setLogLevels?.(levels);
  }

  private dispatch(emit: (target: LoggerService) => void): void {
    if (this.delegate) {
      emit(this.delegate);
      return;
    }
    // Always log via the fallback so output is visible immediately,
    // and buffer it so the eventual delegate also receives it.
    emit(this.fallback);
    this.buffer.push(() => {
      if (this.delegate) emit(this.delegate);
    });
  }
}
