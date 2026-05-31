import { describe, expect, it } from 'bun:test';
import { mergeTerminalSessionPolicy } from '@/server/lilka/terminal/domain/policies/merge-terminal-session.policy';

describe('mergeTerminalSessionPolicy', () => {
  it('returns default values when no policy provided', () => {
    const policy = mergeTerminalSessionPolicy();

    expect(policy.maxSessions).toBe(6);
    expect(policy.sessionTtlMs).toBe(30 * 60 * 1000);
  });

  it('merges partial overrides with defaults', () => {
    const policy = mergeTerminalSessionPolicy({ maxSessions: 2 });

    expect(policy.maxSessions).toBe(2);
    expect(policy.sessionTtlMs).toBe(30 * 60 * 1000);
  });
});
