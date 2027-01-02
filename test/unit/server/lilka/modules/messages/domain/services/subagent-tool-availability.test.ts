import { describe, expect, it } from 'bun:test';
import {
  isStreamInterceptedToolName,
  isSubagentMessageToolName,
  isSubagentToolAvailable,
  SUBAGENT_TOOL_NAMES,
} from '@/server/shared/types/message-generation.type';

describe('isSubagentToolAvailable', () => {
  it('always allows non-subagent tools', () => {
    expect(isSubagentToolAvailable('read_file')).toBe(true);
    expect(isSubagentToolAvailable('run_shell', { currentDepth: 0 })).toBe(true);
  });

  it('always allows message_subagent (persisted subagent, not depth-gated)', () => {
    expect(isSubagentToolAvailable('message_subagent')).toBe(true);
    expect(isSubagentToolAvailable('message_subagent', { currentDepth: 0 })).toBe(true);
    expect(
      isSubagentToolAvailable('message_subagent', {
        currentDepth: 2,
        maxDepth: 3,
        subagentRole: 'worker',
      }),
    ).toBe(true);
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
    expect(
      isSubagentToolAvailable('spawn_subagent', {
        currentDepth: 1,
        maxDepth: 3,
        subagentRole: 'team-leader',
      }),
    ).toBe(true);
    // workers cannot spawn
    expect(
      isSubagentToolAvailable('spawn_subagent', {
        currentDepth: 1,
        maxDepth: 3,
        subagentRole: 'worker',
      }),
    ).toBe(false);
    // not at root
    expect(
      isSubagentToolAvailable('spawn_subagent', {
        currentDepth: 0,
        maxDepth: 3,
        subagentRole: 'team-leader',
      }),
    ).toBe(false);
    // would exceed depth
    expect(
      isSubagentToolAvailable('spawn_subagent', {
        currentDepth: 2,
        maxDepth: 3,
        subagentRole: 'team-leader',
      }),
    ).toBe(false);
  });

  describe('ask_parent', () => {
    it('is available to any subagent below the root (depth > 0), including workers', () => {
      expect(
        isSubagentToolAvailable('ask_parent', {
          currentDepth: 1,
          subagentRole: 'worker',
        }),
      ).toBe(true);
      expect(
        isSubagentToolAvailable('ask_parent', {
          currentDepth: 1,
          subagentRole: 'team-leader',
        }),
      ).toBe(true);
      expect(
        isSubagentToolAvailable('ask_parent', {
          currentDepth: 2,
          subagentRole: 'worker',
        }),
      ).toBe(true);
    });

    it('is NOT available at the root (there is no parent to ask)', () => {
      expect(
        isSubagentToolAvailable('ask_parent', {
          currentDepth: 0,
          subagentRole: 'worker',
        }),
      ).toBe(false);
      expect(isSubagentToolAvailable('ask_parent', { currentDepth: 0 })).toBe(false);
    });

    it('is available at depth 0 when the conversation is a persisted subagent (has a parent conversation)', () => {
      expect(
        isSubagentToolAvailable('ask_parent', {
          currentDepth: 0,
          hasParentConversation: true,
        }),
      ).toBe(true);
    });

    it('stays unavailable at depth 0 for a root conversation (no parent)', () => {
      expect(
        isSubagentToolAvailable('ask_parent', {
          currentDepth: 0,
          hasParentConversation: false,
        }),
      ).toBe(false);
    });

    it('is denied without context', () => {
      expect(isSubagentToolAvailable('ask_parent')).toBe(false);
    });
  });

  describe('submit_result', () => {
    it('is blocked at root depth 0 so it never leaks into root catalogs', () => {
      expect(isSubagentToolAvailable('submit_result', { currentDepth: 0 })).toBe(false);
      expect(isSubagentToolAvailable('submit_result', { currentDepth: 0, hasParentConversation: true })).toBe(false);
      expect(isSubagentToolAvailable('submit_result', { currentDepth: 0, subagentRole: 'team-leader' })).toBe(false);
    });

    it('is available at depth > 0 for both team leaders and workers', () => {
      expect(isSubagentToolAvailable('submit_result', { currentDepth: 1, subagentRole: 'team-leader' })).toBe(true);
      expect(isSubagentToolAvailable('submit_result', { currentDepth: 1, subagentRole: 'worker' })).toBe(true);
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

  it('leaves the persisted-subagent verbs to their DotAgents bridges', () => {
    expect(isStreamInterceptedToolName('message_subagent')).toBe(false);
    expect(isStreamInterceptedToolName('inspect_subagent_delivery')).toBe(false);
    expect(isSubagentMessageToolName('message_subagent')).toBe(true);
    expect(isSubagentMessageToolName('inspect_subagent_delivery')).toBe(true);
  });

  it('does not intercept ordinary tools', () => {
    expect(isStreamInterceptedToolName('read_file')).toBe(false);
  });
});
