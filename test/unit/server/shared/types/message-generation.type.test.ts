import { describe, expect, it } from 'bun:test';
import { isSubagentToolAvailable, SUBAGENT_TOOL_NAMES } from '@/server/shared/types/message-generation.type';

describe('message-generation.type isSubagentToolAvailable', () => {
  it('blocks submit_result at root depth 0 so it never leaks into root agent catalogs', () => {
    expect(isSubagentToolAvailable('submit_result', { currentDepth: 0 })).toBe(false);
    expect(isSubagentToolAvailable('submit_result', { currentDepth: 0, maxDepth: 3 })).toBe(false);
    expect(isSubagentToolAvailable('submit_result', { currentDepth: 0, subagentRole: 'team-leader' })).toBe(false);
    expect(isSubagentToolAvailable('submit_result', { currentDepth: 0, hasParentConversation: true })).toBe(false);
  });

  it('allows submit_result only for subagents running below depth 0', () => {
    expect(isSubagentToolAvailable('submit_result', { currentDepth: 1, subagentRole: 'team-leader' })).toBe(true);
    expect(isSubagentToolAvailable('submit_result', { currentDepth: 1, subagentRole: 'worker' })).toBe(true);
    expect(isSubagentToolAvailable('submit_result', { currentDepth: 2, maxDepth: 3, subagentRole: 'worker' })).toBe(true);
  });

  it('denies all ephemeral subagent tools when execution context is absent', () => {
    for (const toolName of SUBAGENT_TOOL_NAMES) {
      expect(isSubagentToolAvailable(toolName)).toBe(false);
    }
  });
});
