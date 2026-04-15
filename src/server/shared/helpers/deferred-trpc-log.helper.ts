import { ConsoleLogger, type LoggerService } from '@nestjs/common';

export class DeferredTrpcLogger implements LoggerService {
  private delegate: LoggerService | null = null;
  private readonly fallback: LoggerService = new ConsoleLogger('TRPC');
  private readonly buffer: Array<() => void> = [];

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

    emit(this.fallback);

    this.buffer.push(() => {
      if (this.delegate) emit(this.delegate);
    });
  }
}
