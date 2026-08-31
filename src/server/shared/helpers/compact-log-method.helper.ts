import type { LogFn, Logger } from 'pino';

const REDUNDANT_INFO_CONTEXT = /(?:Repository|Router|Seed)$|^(?:RouterExplorer|RoutesResolver)$/;
const READ_ONLY_USE_CASE_CONTEXT = /^(?:Browse|Find|Get|List|Query|Read|Resolve|Search).+UseCase$/;

function logContext(args: Parameters<LogFn>): string | undefined {
  const record = args.find(
    (argument): argument is Record<string, unknown> =>
      typeof argument === 'object' && argument !== null && !Array.isArray(argument),
  );
  return typeof record?.context === 'string' ? record.context : undefined;
}

/**
 * Keeps the global `info` level while removing implementation-detail chatter
 * from the compact development terminal. Mutations and lifecycle events remain
 * visible; repository, transport, seed and read-only tracing is available at
 * `debug` when compact logging is disabled.
 */
export function compactLogMethod(this: Logger, args: Parameters<LogFn>, method: LogFn, level: number): void {
  const context = logContext(args);
  if (level === 30 && context && (REDUNDANT_INFO_CONTEXT.test(context) || READ_ONLY_USE_CASE_CONTEXT.test(context))) return;
  method.apply(this, args);
}
