import { DEFAULT_TERMINAL_SESSION_POLICY, type TerminalSessionPolicy } from './terminal-session.policy';

export function mergeTerminalSessionPolicy(policy?: Partial<TerminalSessionPolicy>): TerminalSessionPolicy {
  return { ...DEFAULT_TERMINAL_SESSION_POLICY, ...policy };
}
