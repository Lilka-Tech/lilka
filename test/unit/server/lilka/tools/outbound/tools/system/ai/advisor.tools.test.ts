import { describe, expect, it } from 'bun:test';
import { AdvisorTools } from '@/server/lilka/tools/outbound/tools/system/ai/advisor.tools';
import { ADVISOR_STYLE_TOOL_NAMES, ASK_ADVISOR_TOOL_NAMES, isSubagentToolAvailable, SUBAGENT_TOOL_NAMES } from '@/server/shared/types/message-generation.type';

describe('ask_advisor tool definition', () => {
  const advisor = AdvisorTools.ask_advisor;

  it('is defined in the ai group with question required and advisor identifiers optional', () => {
    expect(advisor).toBeDefined();
    expect(advisor.name).toBe('ask_advisor');
    expect(advisor.group).toBe('ai');
    const schema = advisor.parametersSchema as { properties: Record<string, unknown>; required: string[] };
    expect(Object.keys(schema.properties)).toEqual(expect.arrayContaining(['advisorId', 'advisorName', 'question', 'context']));
    expect(schema.required).toEqual(['question']);
  });
});

describe('advisor-style tool name recognition', () => {
  it('exposes ask_advisor as its own name set', () => {
    expect(ASK_ADVISOR_TOOL_NAMES).toEqual(['ask_advisor']);
  });

  it('combines subagent and advisor tools into the intercepted set', () => {
    expect([...ADVISOR_STYLE_TOOL_NAMES].sort()).toEqual([...SUBAGENT_TOOL_NAMES, ...ASK_ADVISOR_TOOL_NAMES].sort());
    expect(ADVISOR_STYLE_TOOL_NAMES).toContain('ask_advisor');
  });

  it('keeps ask_advisor available at any depth (unlike gated subagent tools)', () => {
    // ask_advisor is not a SUBAGENT_TOOL_NAME, so availability is unrestricted by depth.
    expect(isSubagentToolAvailable('ask_advisor')).toBe(true);
    expect(isSubagentToolAvailable('ask_advisor', { currentDepth: 2, maxDepth: 3 })).toBe(true);
    // Sanity: a real subagent tool is still gated.
    expect(isSubagentToolAvailable('spawn_subagent')).toBe(false);
  });
});
