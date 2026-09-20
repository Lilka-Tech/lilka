import { describe, expect, test } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import {
  createAdvisorRunBudget,
  narrowAdvisorCapabilities,
  narrowAdvisorContext,
  reserveAdvisorCall,
  reserveAdvisorRun,
} from '@/server/lilka/messages/domain/services/advisor-boundary';
import { hasSuccessfulAdvisorTransfer } from '@/server/lilka/messages/domain/services/task-control-tool-result';
import { resolveAdvisorPolicy } from '@/server/shared/types/advisor-policy';
import { CognitivePolicySchema, resolveChildExecutionLimits } from '@/server/shared/types/cognitive-policy';

function agent(overrides: Partial<AgentEntity> = {}): AgentEntity {
  return {
    cognitivePolicy: CognitivePolicySchema.parse({ version: 1, controller: 'closed' }),
    knowledgeLabIds: ['shared', 'secret'],
    ...overrides,
  } as AgentEntity;
}

describe('COMP-05/06/16 explicit auxiliary boundaries', () => {
  test('defaults share no automatic retrieval or tools; purpose and limits remain inspectable', () => {
    const policy = resolveAdvisorPolicy();
    expect(policy.context).toEqual({ maxChars: 12000, includeMemory: false, includeKnowledge: false, includeGuides: false });
    expect(policy.permissions.toolNames).toEqual([]);
    expect(policy.control).toBe('consult');
    expect(policy.limits).toEqual({ maxCalls: 1, maxDepth: 3, timeoutMs: 60000, maxOutputTokens: 2048 });
    expect(narrowAdvisorContext(agent(), agent(), policy).cognitivePolicy?.memory.retrieval).toBe(false);
    expect(narrowAdvisorContext(agent(), agent(), policy).knowledgeLabIds).toEqual([]);
  });

  test('a binding can only reduce both caller and child tools, never grant MCP or another tool', () => {
    const read = { kind: 'tool', toolId: 'read', tool: { name: 'read_file' } };
    const write = { kind: 'tool', toolId: 'write', tool: { name: 'write_file' } };
    const policy = resolveAdvisorPolicy();
    policy.permissions.toolNames = ['read_file', 'write_file', 'external_model'];
    const narrowed = narrowAdvisorCapabilities(
      { toolPermissions: [read, write, { kind: 'mcp', mcpId: 'model' }] as never, skills: [] },
      { toolPermissions: [read, { kind: 'mcp', mcpId: 'model' }] as never, skills: [] },
      policy,
    );
    expect(narrowed.toolPermissions).toEqual([read] as never);
    expect(narrowed.skills).toEqual([]);
  });

  test('opted-in retrieval is intersected with caller scopes and knowledge sources', () => {
    const child = agent();
    const caller = agent({ knowledgeLabIds: ['shared'] });
    caller.cognitivePolicy!.memory.scopes = [];
    caller.cognitivePolicy!.memory.maxResults = 2;
    const policy = resolveAdvisorPolicy();
    policy.context.includeMemory = true;
    policy.context.includeKnowledge = true;
    const result = narrowAdvisorContext(child, caller, policy);
    expect(result.cognitivePolicy!.memory.scopes).toEqual([]);
    expect(result.cognitivePolicy!.memory.maxResults).toBe(2);
    expect(result.knowledgeLabIds).toEqual(['shared']);
    expect(child.knowledgeLabIds).toEqual(['shared', 'secret']);
  });

  test('nested advisors require a shared target and explicit tool name, and cannot increase ancestor grants', () => {
    const broad = resolveAdvisorPolicy();
    broad.control = 'transfer';
    broad.context.includeMemory = true;
    broad.permissions.toolNames = ['write_file'];
    broad.limits.maxDepth = 8;
    const target = { kind: 'advisor', advisorAgentId: 'target', advisorAgent: { name: 'Decider' }, advisorPolicy: broad };
    const child = { toolPermissions: [target, { ...target, advisorAgentId: 'forbidden' }] as never, skills: [] };
    const caller = { toolPermissions: [target] as never, skills: [] };
    const parentPolicy = resolveAdvisorPolicy();
    expect(narrowAdvisorCapabilities(child, caller, parentPolicy).toolPermissions).toEqual([]);
    parentPolicy.permissions.toolNames = ['ask_advisor_decider_0', 'ask_advisor_decider_target'];
    // Use an unambiguous name in the real catalog; ids alone never grant a nested call.
    child.toolPermissions = [target] as never;
    parentPolicy.permissions.toolNames = ['ask_advisor_decider'];
    const narrowed = narrowAdvisorCapabilities(child, caller, parentPolicy).toolPermissions;
    expect(narrowed).toHaveLength(1);
    expect(narrowed[0].advisorPolicy).toMatchObject({
      control: 'consult',
      context: { includeMemory: false },
      permissions: { toolNames: [] },
      limits: { maxDepth: 3 },
    });
    expect(broad.control).toBe('transfer');
    expect(broad.permissions.toolNames).toEqual(['write_file']);
  });

  test('multiple auxiliaries have independent bounded attempts, including unsuccessful attempts', () => {
    const ledger = new Map<string, number>();
    const policy = resolveAdvisorPolicy();
    policy.limits.maxCalls = 2;
    reserveAdvisorCall(ledger, 'a', policy);
    reserveAdvisorCall(ledger, 'b', policy);
    reserveAdvisorCall(ledger, 'a', policy);
    expect([...ledger]).toEqual([
      ['a', 2],
      ['b', 1],
    ]);
    expect(() => reserveAdvisorCall(ledger, 'a', policy)).toThrow('advisor_call_limit');
  });

  test('configured aggregate limits permit more than three deliberate consultations and release concurrency after errors or cancellation', () => {
    const policy = CognitivePolicySchema.parse({ version: 1, controller: 'generative', children: { maxCalls: 5, maxConcurrent: 1, maxDepth: 6 } });
    expect(resolveChildExecutionLimits(policy)).toEqual({ maxCalls: 5, maxConcurrent: 1, maxDepth: 6 });
    expect(resolveChildExecutionLimits()).toEqual({ maxCalls: 3, maxConcurrent: 3, maxDepth: 3 });
    const budget = createAdvisorRunBudget();
    const release = reserveAdvisorRun(budget, policy);
    expect(() => reserveAdvisorRun(budget, policy)).toThrow('advisor_concurrency_limit');
    release();
    release();
    for (let index = 0; index < 4; index++) reserveAdvisorRun(budget, policy)();
    expect(budget).toEqual({ attempts: 5, active: 0 });
    expect(() => reserveAdvisorRun(budget, policy)).toThrow('advisor_total_call_limit');
    policy.children.maxCalls = 0;
    expect(() => reserveAdvisorRun(createAdvisorRunBudget(), policy)).toThrow('advisor_total_call_limit');
  });

  test('only a successful correlated transfer returns task control to the recipient', () => {
    const call = { toolName: 'ask_advisor_writer', toolCallId: 'call' };
    const result = { ...call, output: { control: 'transfer', controlOwnerId: 'writer', advisorId: 'writer', text: 'done' } };
    expect(hasSuccessfulAdvisorTransfer({ steps: [{ toolCalls: [call], toolResults: [result] }] })).toBe(true);
    for (const output of [
      { ...result.output, control: 'consult' },
      { ...result.output, controlOwnerId: 'caller' },
      { ...result.output, error: 'failed' },
    ]) {
      expect(hasSuccessfulAdvisorTransfer({ steps: [{ toolCalls: [call], toolResults: [{ ...result, output }] }] })).toBe(false);
    }
    expect(hasSuccessfulAdvisorTransfer({ steps: [{ toolCalls: [call], toolResults: [{ ...result, toolCallId: 'wrong' }] }] })).toBe(false);
  });
});
