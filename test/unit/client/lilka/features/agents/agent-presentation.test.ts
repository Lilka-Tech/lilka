import { describe, expect, it } from 'bun:test';
import {
  classifyAgentGroup,
  findDuplicateAgentNames,
  getAgentExecutionLabel,
  getPrimaryAcpProvider,
  getAgentSidebarMeta,
  isAcpAgent,
  isMissingLlmModel,
} from '@/client/lilka/features/agents/agentPresentation';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';

function agent(overrides: Partial<Parameters<typeof isAcpAgent>[0]> & { id?: string; name?: string; description?: string }) {
  return {
    id: overrides.id ?? 'abcdef12-3456-7890-abcd-ef1234567890',
    name: overrides.name ?? 'Agent',
    description: overrides.description ?? '',
    type: overrides.type ?? AgentType.INTERNAL,
    acpCommand: overrides.acpCommand ?? null,
    model: overrides.model ?? null,
    emoji: null,
  };
}

describe('agentPresentation', () => {
  it('resolves the current ACP backend from the execution sequence for direct chat', () => {
    expect(
      getPrimaryAcpProvider({
        acpProvider: null,
        executionSequence: [{ type: 'acp', id: 'provider-1', name: 'Codex ACP', command: 'codex-acp' }],
      }),
    ).toEqual({ id: 'provider-1', name: 'Codex ACP', command: 'codex-acp' });
  });

  it('treats ACP agents by type or command', () => {
    expect(isAcpAgent(agent({ type: AgentType.ACP }))).toBe(true);
    expect(isAcpAgent(agent({ type: AgentType.INTERNAL, acpCommand: 'kiro-cli chat' }))).toBe(true);
    expect(isAcpAgent(agent({ type: AgentType.INTERNAL }))).toBe(false);
  });

  it('labels ACP execution without Sem modelo', () => {
    expect(getAgentExecutionLabel(agent({ type: AgentType.ACP, acpCommand: 'kiro-cli chat' }))).toBe('kiro-cli chat');
    expect(getAgentExecutionLabel(agent({ type: AgentType.ACP }))).toBe('ACP externo');
  });

  it('flags missing model only for LLM agents', () => {
    expect(isMissingLlmModel(agent({ type: AgentType.INTERNAL }))).toBe(true);
    expect(isMissingLlmModel(agent({ type: AgentType.ACP, acpCommand: 'kiro' }))).toBe(false);
    expect(isMissingLlmModel(agent({ model: { name: 'gpt-4' } as never }))).toBe(false);
  });

  it('classifies ACP agents with command into acp group', () => {
    expect(classifyAgentGroup(agent({ type: AgentType.INTERNAL, acpCommand: 'kiro' }))).toBe('acp');
  });

  it('disambiguates duplicate sidebar names', () => {
    const agents = [agent({ id: '11111111-1111-1111-1111-111111111111', name: 'QA' }), agent({ id: '22222222-2222-2222-2222-222222222222', name: 'QA' })];
    const duplicates = findDuplicateAgentNames(agents);
    expect(duplicates.has('qa')).toBe(true);
    expect(getAgentSidebarMeta(agents[0], duplicates)).toContain('a_111111');
    expect(getAgentSidebarMeta(agents[1], duplicates)).toContain('a_222222');
  });
});
