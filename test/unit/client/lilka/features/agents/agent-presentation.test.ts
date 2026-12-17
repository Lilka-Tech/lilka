import { describe, expect, it } from 'bun:test';
import {
  classifyAgentGroup,
  findDuplicateAgentNames,
  getAgentExecutionLabel,
  getAgentSidebarMeta,
  getPrimaryAcpProvider,
  hasAcpExecutionFallback,
  isAcpAgent,
  isMissingLlmModel,
  shouldExposeAcpOptionsInChat,
  shouldWarmAcpInChat,
} from '@/client/lilka/utils/agentPresentation';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';

function agent(overrides: Partial<Parameters<typeof isAcpAgent>[0]> & { id?: string; name?: string; description?: string }) {
  return {
    id: overrides.id ?? 'abcdef12-3456-7890-abcd-ef1234567890',
    name: overrides.name ?? 'Agent',
    description: overrides.description ?? '',
    type: overrides.type ?? AgentType.INTERNAL,
    acpCommand: overrides.acpCommand ?? null,
    model: overrides.model ?? null,
  };
}

describe('agentPresentation', () => {
  it('presents Lilka Free as a model provider even when legacy ACP metadata exists', () => {
    const free = { ...agent({ type: AgentType.ACP, acpCommand: 'legacy-acp' }), executionSequence: [{ type: 'model', id: 'free', name: 'Lilka Free' }] };
    expect(isAcpAgent(free)).toBe(false);
    expect(getAgentExecutionLabel(free)).toBe('Lilka Free');
  });

  it('hides chat ACP options when the agent configures fallbacks after ACP', () => {
    const withFallback = {
      executionSequence: [
        { type: 'acp', id: 'provider-1', name: 'Codex ACP', command: 'codex-acp' },
        { type: 'model', id: 'model-1', name: 'Backup' },
      ],
    };
    expect(hasAcpExecutionFallback(withFallback)).toBe(true);
    expect(shouldExposeAcpOptionsInChat(withFallback)).toBe(false);
    expect(
      shouldExposeAcpOptionsInChat({
        executionSequence: [{ type: 'acp', id: 'provider-1', name: 'Codex ACP', command: 'codex-acp' }],
      }),
    ).toBe(true);
  });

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
    expect(getAgentExecutionLabel(agent({ type: AgentType.ACP }))).toBe('External ACP');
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

it('warms ACP only for standalone ACP agents and never for Lilka Free or model-primary agents', () => {
  const standaloneAcp = {
    executionSequence: [{ type: 'acp', id: 'a', name: 'ACP', command: 'acp' }],
  };
  const modelWithTrailingAcp = {
    executionSequence: [
      { type: 'model', id: 'm', name: 'Model' },
      { type: 'acp', id: 'a', name: 'ACP', command: 'acp' },
    ],
  };
  const free = { executionSequence: [{ type: 'model', id: 'f', name: 'Lilka Free', provider: { name: 'lilka-free' } }] };
  expect(shouldWarmAcpInChat(standaloneAcp)).toBe(true);
  expect(shouldExposeAcpOptionsInChat(standaloneAcp)).toBe(true);
  expect(shouldWarmAcpInChat(modelWithTrailingAcp)).toBe(false);
  expect(shouldExposeAcpOptionsInChat(modelWithTrailingAcp)).toBe(false);
  expect(shouldWarmAcpInChat(free)).toBe(false);
  expect(shouldExposeAcpOptionsInChat(free)).toBe(false);
  expect(shouldWarmAcpInChat({ executionSequence: [{ type: 'model', id: 'm', name: 'Model' }] })).toBe(false);
});
