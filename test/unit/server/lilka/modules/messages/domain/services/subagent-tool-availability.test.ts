import { describe, expect, it } from 'bun:test';
import { isStreamInterceptedToolName, isSubagentToolAvailable, SUBAGENT_TOOL_NAMES } from '@/server/shared/types/message-generation.type';

describe('isSubagentToolAvailable', () => {
  it('always allows non-subagent tools', () => {
    expect(isSubagentToolAvailable('read_file')).toBe(true);
    expect(isSubagentToolAvailable('run_shell', { currentDepth: 0 })).toBe(true);
  });

  it('denies subagent tools when no context is provided', () => {
    for (const name of SUBAGENT_TOOL_NAMES) {
      expect(isSubagentToolAvailable(name)).toBe(false);
    }
  });

  it('exposes spawn_subagent_team only at the root (depth 0)', () => {
    expect(isSubagentToolAvailable('spawn_subagent_team', { currentDepth: 0 })).toBe(true);
    expect(isSubagentToolAvailable('spawn_subagent_team', { currentDepth: 1 })).toBe(false);
  });

  it('exposes spawn_subagent only to non-worker subagents below the root and within depth', () => {
    expect(isSubagentToolAvailable('spawn_subagent', { currentDepth: 1, maxDepth: 3, subagentRole: 'team-leader' })).toBe(true);
    // workers cannot spawn
    expect(isSubagentToolAvailable('spawn_subagent', { currentDepth: 1, maxDepth: 3, subagentRole: 'worker' })).toBe(false);
    // not at root
    expect(isSubagentToolAvailable('spawn_subagent', { currentDepth: 0, maxDepth: 3, subagentRole: 'team-leader' })).toBe(false);
    // would exceed depth
    expect(isSubagentToolAvailable('spawn_subagent', { currentDepth: 2, maxDepth: 3, subagentRole: 'team-leader' })).toBe(false);
  });

  describe('ask_parent', () => {
    it('is available to any subagent below the root (depth > 0), including workers', () => {
      expect(isSubagentToolAvailable('ask_parent', { currentDepth: 1, subagentRole: 'worker' })).toBe(true);
      expect(isSubagentToolAvailable('ask_parent', { currentDepth: 1, subagentRole: 'team-leader' })).toBe(true);
      expect(isSubagentToolAvailable('ask_parent', { currentDepth: 2, subagentRole: 'worker' })).toBe(true);
    });

    it('is NOT available at the root (there is no parent to ask)', () => {
      expect(isSubagentToolAvailable('ask_parent', { currentDepth: 0, subagentRole: 'worker' })).toBe(false);
      expect(isSubagentToolAvailable('ask_parent', { currentDepth: 0 })).toBe(false);
    });

    it('is denied without context', () => {
      expect(isSubagentToolAvailable('ask_parent')).toBe(false);
    });
  });
});

describe('isStreamInterceptedToolName', () => {
  it('treats ask_parent as a stream-intercepted (declaration-only) tool', () => {
    expect(isStreamInterceptedToolName('ask_parent')).toBe(true);
  });

  it('treats the other subagent tools as intercepted', () => {
    expect(isStreamInterceptedToolName('spawn_subagent')).toBe(true);
    expect(isStreamInterceptedToolName('spawn_subagent_team')).toBe(true);
    expect(isStreamInterceptedToolName('submit_result')).toBe(true);
  });

  it('does not intercept ordinary tools', () => {
    expect(isStreamInterceptedToolName('read_file')).toBe(false);
  });
});
