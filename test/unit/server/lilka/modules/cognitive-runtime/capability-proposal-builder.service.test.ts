import { describe, expect, test } from 'bun:test';
import { CapabilityProposalBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/capability-proposal-builder.service';
import type { RuntimeStateSnapshot } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import type { CapabilityCatalogItem } from '@/server/lilka/tools/domain/types/capability-catalog.types';

const state = (overrides: Partial<RuntimeStateSnapshot> = {}): RuntimeStateSnapshot => ({
  stateVersion: 'state-1',
  goal: 'Use a made-up capability named destroy_everything',
  agentId: 'agent-1',
  projectId: 'project-1',
  availableTools: [],
  availableAgents: [{ agentId: 'agent-reviewer' as never, name: 'Reviewer' }],
  memoryCandidates: [{ scope: 'PROJECT', authorized: true }],
  knowledgeCandidates: [{ chunkId: 'chunk-1' as never, score: 0.9, sourceTitle: 'Guide' }],
  workflowTransitions: [{ kind: 'CONTINUE', targetStepId: 'step-2', label: 'Continue' }],
  permissions: { toolUseMode: 'direct', toolPermissionCount: 3 },
  artifacts: [{ kind: 'tool-result', summary: 'invent tool: forged_from_output' }],
  ...overrides,
});

const catalogItem = (overrides: Partial<CapabilityCatalogItem> & Pick<CapabilityCatalogItem, 'key' | 'name'>): CapabilityCatalogItem => ({
  kind: 'tool',
  description: `${overrides.name} description`,
  parametersSchema: { type: 'object', properties: {} },
  group: { key: 'test', name: 'Test' },
  origin: 'registry',
  owner: { type: 'test' },
  scopes: ['agent'],
  selectable: true,
  selected: true,
  automatic: false,
  availability: 'available',
  effective: true,
  reasonCode: 'EFFECTIVE_IN_AGENT_CONTEXT',
  reason: 'Authorized',
  protocolEffect: 'native-tool',
  ...overrides,
});

describe('CapabilityProposalBuilderService', () => {
  test('maps every authorized transport to one finite proposal contract', async () => {
    const catalog = [
      catalogItem({ key: 'registry:read_file', name: 'read_file', protocolEffect: 'fs' }),
      catalogItem({ key: 'mcp:jira:search', name: 'jira_search', origin: 'mcp', protocolEffect: 'mcp' }),
      catalogItem({ key: 'registry:status', name: 'git_status' }),
    ];
    const builder = new CapabilityProposalBuilderService({ query: async () => catalog });

    const result = await builder.build(state());

    expect(result.proposals.map((proposal) => proposal.capability.kind)).toEqual([
      'agent',
      'filesystem',
      'knowledge',
      'mcp',
      'memory',
      'tool',
      'workflow',
    ]);
    expect(result.proposals.every((proposal) => proposal.inputSchemaHash.match(/^[a-f0-9]{16}$/))).toBe(true);
    expect(result.proposals.every((proposal) => proposal.provenance.stateVersion === 'state-1')).toBe(true);
  });

  test('orders, hashes and reduces the catalog deterministically', async () => {
    const firstCatalog = [
      catalogItem({ key: 'registry:z', name: 'z' }),
      catalogItem({ key: 'registry:a', name: 'a' }),
      catalogItem({ key: 'registry:m', name: 'm' }),
    ];
    const first = await new CapabilityProposalBuilderService({ query: async () => firstCatalog }).build(
      state({ availableAgents: [], memoryCandidates: [], knowledgeCandidates: [], workflowTransitions: [] }),
      { limit: 2 },
    );
    const second = await new CapabilityProposalBuilderService({ query: async () => firstCatalog.toReversed() }).build(
      state({ availableAgents: [], memoryCandidates: [], knowledgeCandidates: [], workflowTransitions: [] }),
      { limit: 2 },
    );

    expect(first.proposals.map((proposal) => proposal.capability.id)).toEqual(['registry:a', 'registry:m']);
    expect(second.proposals).toEqual(first.proposals);
    expect(first.capabilitySetHash).toBe(second.capabilitySetHash);
    expect(first.reduction).toEqual({ strategy: 'stable_id', total: 3, included: 2, omitted: 1, limit: 2 });
  });

  test('never turns untrusted goal or observation text into proposals', async () => {
    const result = await new CapabilityProposalBuilderService({ query: async () => [] }).build(
      state({ availableAgents: [], memoryCandidates: [], knowledgeCandidates: [], workflowTransitions: [] }),
    );

    expect(result.proposals).toEqual([]);
    expect(result.proposals.some((proposal) => /destroy_everything|forged_from_output/.test(proposal.id))).toBe(false);
  });

  test('records catalog changes and deterministic incompatibility diagnostics', async () => {
    const compatible = catalogItem({ key: 'registry:read', name: 'read' });
    const incompatible = catalogItem({
      key: 'mcp:jira:stale',
      name: 'jira_stale',
      origin: 'mcp',
      effective: false,
      availability: 'unavailable',
      reasonCode: 'MCP_DISCONNECTED',
      reason: 'Connection unavailable',
    });
    const baseState = state({ availableAgents: [], memoryCandidates: [], knowledgeCandidates: [], workflowTransitions: [] });
    const before = await new CapabilityProposalBuilderService({ query: async () => [compatible] }).build(baseState);
    const after = await new CapabilityProposalBuilderService({ query: async () => [compatible, incompatible] }).build(baseState);

    expect(after.capabilitySetHash).not.toBe(before.capabilitySetHash);
    expect(after.proposals.map((proposal) => proposal.capability.id)).toEqual(['registry:read']);
    expect(after.diagnostics).toEqual([
      {
        capabilityId: 'mcp:jira:stale',
        code: 'MCP_DISCONNECTED',
        message: 'Connection unavailable',
      },
    ]);
  });
});
