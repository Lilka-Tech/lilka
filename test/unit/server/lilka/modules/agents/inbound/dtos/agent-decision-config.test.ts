import { describe, expect, it } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentResponseSchema, CreateAgentSchema, toAgentResponse, UpdateAgentSchema } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';

const agentId = '00000000-0000-4000-8000-000000000501';
const decisionModelId = '00000000-0000-4000-8000-000000000502';

function buildBaseAgent(overrides: Partial<AgentEntity> = {}): AgentEntity {
  return {
    id: agentId,
    type: AgentType.INTERNAL,
    name: 'Test Agent',
    description: '',
    executionSequence: [],
    toolUseMode: AgentCapabilityMode.DIRECT,
    skillUseMode: AgentCapabilityMode.DIRECT,
    mcpUseMode: AgentCapabilityMode.DIRECT,
    toolExecutionMode: ToolExecutionMode.SYNC,
    injectSkillMarkdown: false,
    injectKnowledgeContext: false,
    fallbackModelIds: [],
    fallbackAcpProviderIds: [],
    scopeType: AgentScopeType.GLOBAL,
    contextStrategy: AgentContextStrategy.SLIDING_WINDOW,
    decisionMode: DecisionMode.NONE,
    toolCallPermissions: [],
    knowledgeLabIds: [],
    knowledgeLabBindings: [],
    ...overrides,
  } as AgentEntity;
}

describe('Agent decision config DTOs', () => {
  it('accepts decisionModelId/decisionMode/decisionPolicy on create', () => {
    const result = CreateAgentSchema.safeParse({
      name: 'Router agent',
      decisionModelId,
      decisionMode: 'authority',
      decisionPolicy: { enabledDomains: ['tool_routing'], thresholds: { default: 0.8 } },
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.decisionModelId).toBe(decisionModelId);
    expect(result.data.decisionMode).toBe('authority');
    expect(result.data.decisionPolicy?.enabledDomains).toEqual(['tool_routing']);
  });

  it('defaults decisionMode to none when omitted on create', () => {
    const result = CreateAgentSchema.safeParse({ name: 'Plain agent' });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.decisionMode).toBe('none');
    expect(result.data.decisionModelId).toBeUndefined();
  });

  it('accepts a partial decision field update without resetting other fields', () => {
    const result = UpdateAgentSchema.safeParse({ id: agentId, decisionMode: 'shadow' });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.decisionMode).toBe('shadow');
    expect('decisionModelId' in result.data).toBe(false);
  });

  it('round-trips decisionModelId=null and decisionPolicy=null on update', () => {
    const result = UpdateAgentSchema.safeParse({ id: agentId, decisionModelId: null, decisionPolicy: null });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.decisionModelId).toBeNull();
    expect(result.data.decisionPolicy).toBeNull();
  });

  it('toAgentResponse defaults decision fields to none/null for legacy agents', () => {
    const response = toAgentResponse(buildBaseAgent());

    expect(response.decisionModelId).toBeNull();
    expect(response.decisionMode).toBe(DecisionMode.NONE);
    expect(response.decisionPolicy).toBeNull();
    expect(response.decisionModel).toBeNull();
    expect(AgentResponseSchema.safeParse(response).success).toBe(true);
  });

  it('toAgentResponse hydrates the decisionModel relation when present', () => {
    const response = toAgentResponse(
      buildBaseAgent({
        decisionModelId,
        decisionMode: DecisionMode.AUTHORITY,
        decisionModel: {
          id: decisionModelId,
          name: 'Jev Fast Router',
          backendKind: DecisionBackendKind.JEV,
          externalModelId: 'jev-fast-router-v1',
          supportsSpeculativeFanOut: true,
        } as AgentEntity['decisionModel'],
      }),
    );

    expect(response.decisionMode).toBe(DecisionMode.AUTHORITY);
    expect(response.decisionModel).toEqual({ id: decisionModelId, name: 'Jev Fast Router', backendKind: DecisionBackendKind.JEV });
    expect(AgentResponseSchema.safeParse(response).success).toBe(true);
  });
});
