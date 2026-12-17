import { describe, expect, test } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import {
  createAdvisorRunBudget,
  intersectAdvisorPolicies,
  narrowAdvisorCapabilities,
  narrowAdvisorContext,
  reserveAdvisorCall,
  reserveAdvisorRun,
} from '@/server/lilka/messages/domain/services/advisor-boundary';
import { hasSuccessfulAdvisorTransfer } from '@/server/lilka/messages/domain/services/task-control-tool-result';
import { resolveAdvisorPolicy } from '@/server/shared/types/advisor-policy';

function agent(overrides: Partial<AgentEntity> = {}): AgentEntity {
  return {
    injectKnowledgeContext: true,
    knowledgeLabIds: ['shared', 'secret'],
    ...overrides,
  } as AgentEntity;
}

describe('COMP-05/06/16 explicit auxiliary boundaries', () => {
  test('defaults share no automatic retrieval or tools; purpose and limits remain inspectable', () => {
    const policy = resolveAdvisorPolicy();
    expect(policy.context).toEqual({ maxChars: 12000, includeMemory: false, includeKnowledge: false });
    expect(policy.permissions.toolNames).toEqual([]);
    expect(policy.control).toBe('consult');
    expect(policy.limits).toEqual({ maxCalls: 1, maxDepth: 3, timeoutMs: 60000, maxOutputTokens: 2048 });
    expect(narrowAdvisorContext(agent(), agent(), policy).injectKnowledgeContext).toBe(false);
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
    const policy = resolveAdvisorPolicy();
    policy.context.includeMemory = true;
    policy.context.includeKnowledge = true;
    const result = narrowAdvisorContext(child, caller, policy);
    expect(result.injectKnowledgeContext).toBe(true);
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
    const limits = { maxCalls: 5, maxConcurrent: 1 };
    const budget = createAdvisorRunBudget();
    const release = reserveAdvisorRun(budget, limits);
    expect(() => reserveAdvisorRun(budget, limits)).toThrow('advisor_concurrency_limit');
    release();
    release();
    for (let index = 0; index < 4; index++) reserveAdvisorRun(budget, limits)();
    expect(budget).toEqual({ attempts: 5, active: 0 });
    expect(() => reserveAdvisorRun(budget, limits)).toThrow('advisor_total_call_limit');
    expect(() => reserveAdvisorRun(createAdvisorRunBudget(), { ...limits, maxCalls: 0 })).toThrow('advisor_total_call_limit');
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

  test('pure System 1 choice advisors may receive strictly intersected readOnlyMcpNames while generative advisors never do', () => {
    const datadog = { kind: 'mcp', mcpId: 'mcp-dd', mcp: { name: 'datadog' } };
    const github = { kind: 'mcp', mcpId: 'mcp-gh', mcp: { name: 'github' } };
    const policy = resolveAdvisorPolicy({ permissions: { toolNames: [], readOnlyMcpNames: ['datadog', 'github'] } });

    // Caller only has datadog; child has datadog + github -> intersection grants ONLY datadog for choice advisors.
    const child = { toolPermissions: [datadog, github] as never, skills: [] };
    const caller = { toolPermissions: [datadog] as never, skills: [] };

    // Generative advisor (allowReadOnlyMcps omitted/false) MUST NOT receive MCPs.
    expect(narrowAdvisorCapabilities(child, caller, policy).toolPermissions).toEqual([]);

    // Choice advisor (allowReadOnlyMcps: true) receives ONLY intersected allowlisted read-only MCPs.
    const choiceNarrowed = narrowAdvisorCapabilities(child, caller, policy, { allowReadOnlyMcps: true });
    expect(choiceNarrowed.toolPermissions).toEqual([datadog] as never);

    // Ancestor policy intersection cannot widen readOnlyMcpNames.
    const parentPolicy = resolveAdvisorPolicy({ permissions: { toolNames: [], readOnlyMcpNames: ['datadog'] } });
    const intersected = intersectAdvisorPolicies(policy, parentPolicy);
    expect(intersected.permissions.readOnlyMcpNames).toEqual(['datadog']);
  });
});
