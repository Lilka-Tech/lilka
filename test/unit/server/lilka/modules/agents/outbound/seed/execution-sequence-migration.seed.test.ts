import { describe, expect, it } from 'bun:test';
import { buildExecutionSequenceFromLegacy } from '@/server/lilka/agents/outbound/seed/execution-sequence-migration.seed';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';

describe('buildExecutionSequenceFromLegacy', () => {
  it('agent with only model + fallbackModelIds → sequence is [model, ...fallbacks] all type model', () => {
    const agent = {
      model: { id: 'model-1' },
      fallbackModelIds: ['model-2', 'model-3'],
      acpProvider: null,
      fallbackAcpProviderIds: [],
    };

    const result = buildExecutionSequenceFromLegacy(agent);

    expect(result).toEqual([
      { type: 'model', id: 'model-1' },
      { type: 'model', id: 'model-2' },
      { type: 'model', id: 'model-3' },
    ]);
  });

  it('agent with only acpProvider + fallbackAcpProviderIds → sequence is [acp, ...fallbacks] all type acp', () => {
    const agent = {
      model: null,
      fallbackModelIds: [],
      acpProvider: { id: 'acp-1' },
      fallbackAcpProviderIds: ['acp-2', 'acp-3'],
      type: AgentType.ACP,
    };

    const result = buildExecutionSequenceFromLegacy(agent);

    expect(result).toEqual([
      { type: 'acp', id: 'acp-1' },
      { type: 'acp', id: 'acp-2' },
      { type: 'acp', id: 'acp-3' },
    ]);
  });

  it('agent with both model and acpProvider (ACP type) → ACP entries first, then model entries', () => {
    const agent = {
      model: { id: 'model-1' },
      fallbackModelIds: ['model-2'],
      acpProvider: { id: 'acp-1' },
      fallbackAcpProviderIds: ['acp-2'],
      type: AgentType.ACP,
    };

    const result = buildExecutionSequenceFromLegacy(agent);

    expect(result).toEqual([
      { type: 'acp', id: 'acp-1' },
      { type: 'acp', id: 'acp-2' },
      { type: 'model', id: 'model-1' },
      { type: 'model', id: 'model-2' },
    ]);
  });

  it('agent with no backends → empty sequence', () => {
    const agent = {
      model: null,
      fallbackModelIds: [],
      acpProvider: null,
      fallbackAcpProviderIds: [],
    };

    const result = buildExecutionSequenceFromLegacy(agent);

    expect(result).toEqual([]);
  });

  it('agent with type=acp and acpCommand but no acpProvider → empty sequence (no ID to reference)', () => {
    const agent = {
      model: null,
      fallbackModelIds: [],
      acpProvider: null,
      fallbackAcpProviderIds: [],
      acpCommand: 'codex-acp',
      type: AgentType.ACP,
    };

    const result = buildExecutionSequenceFromLegacy(agent);

    expect(result).toEqual([]);
  });

  it('deduplicates fallback IDs that match the primary', () => {
    const agent = {
      model: { id: 'model-1' },
      fallbackModelIds: ['model-1', 'model-2'],
      acpProvider: null,
      fallbackAcpProviderIds: [],
    };

    const result = buildExecutionSequenceFromLegacy(agent);

    expect(result).toEqual([
      { type: 'model', id: 'model-1' },
      { type: 'model', id: 'model-2' },
    ]);
  });
});
