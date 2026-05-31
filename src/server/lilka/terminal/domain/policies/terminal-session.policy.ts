export type TerminalSessionPolicy = {
  maxSessions: number;
  sessionTtlMs: number;
  maxInputBytes: number;
  maxShellCommandTimeoutMs: number;
};

export const TERMINAL_SESSION_POLICY = Symbol('TERMINAL_SESSION_POLICY');

export const DEFAULT_TERMINAL_SESSION_POLICY: TerminalSessionPolicy = {
  maxSessions: 6,
  sessionTtlMs: 30 * 60 * 1000,
  maxInputBytes: 64 * 1024,
  maxShellCommandTimeoutMs: 120_000,
};
