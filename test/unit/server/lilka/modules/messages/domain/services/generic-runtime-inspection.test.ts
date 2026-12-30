import { describe, expect, it } from 'bun:test';
import { AgentRuntimeInspector } from '@/server/lilka/agents/application/services/agent-runtime-inspection.service';
import { AgentRouter } from '@/server/lilka/agents/inbound/routers/agent.router';
import { ClosedConversationSessionService } from '@/server/lilka/messages/domain/services/closed-conversation-session.service';
import { AgentCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';

const agent = {
  id: 'agent-1',
  scopeProjectId: 'project-1',
  injectMemoryContext: true,
  injectKnowledgeContext: false,
  resolvedExecutionSequence: [
    {
      type: 'model',
      id: 'model-1',
      entity: {
        name: 'Primary',
        supportsStreaming: true,
        supportsTools: true,
        apiKey: 'secret',
      },
    },
    {
      type: 'acp',
      id: 'acp-1',
      entity: { name: 'Fallback', command: 'protected' },
    },
  ],
} as any;

describe('generic Agent runtime inspection', () => {
  it('reports legacy choice engines as unavailable through the Agent query route', async () => {
    const router = Object.create(AgentRouter.prototype) as AgentRouter & { queryAgentByIdUseCase: unknown; runtimeInspector: unknown };
    router.queryAgentByIdUseCase = {
      execute: async () => ({ ...agent, resolvedExecutionSequence: [{ type: 'model', id: 'jev-1', entity: { name: 'Jev', interactionKind: 'choice' } }] }),
    };
    router.runtimeInspector = new AgentRuntimeInspector();
    const plan = await router.queryAgentEffectiveRuntime({ agentId: 'agent-1', projectId: 'project-1' });
    expect(plan.operations[0]?.engine?.interactionKind).toBe('choice');
    expect(plan.operations[0]?.contractStatus).toBe('unavailable');
    expect(plan.compatibilityDiagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'system_one_removed' })]));
    await expect(router.queryAgentEffectiveRuntime({ agentId: 'agent-1', projectId: 'other' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('redacts credentials and default-response text while marking choice engines unavailable', async () => {
    const choice = {
      ...agent,
      defaultResponses: [{ id: 'default-1', label: 'No access', text: 'Cannot access that file.' }],
      toolCallPermissions: [{ tool: { name: 'file_read' } }, { advisorAgent: { name: 'Research' } }],
      resolvedExecutionSequence: [
        {
          type: 'model',
          id: 'jev-1',
          entity: { name: 'jev-latest', interactionKind: 'choice', supportsTools: true, supportsStreaming: false, provider: { apiKey: 'secret-key' } },
        },
        agent.resolvedExecutionSequence[1],
      ],
    };
    const result = await new AgentRuntimeInspector().inspect({ agent: choice, projectId: 'project-1' });
    expect(result.operations[0]?.engine?.capabilities).toEqual(['choice', 'tools']);
    expect(result.operations[0]?.engine?.interactionKind).toBe('choice');
    expect(result.hasSubagentRoute).toBe(true);
    expect(result.operations[0]?.questionKind).toBe('choice');
    expect(result.operations[0]?.capabilityScope.allowed).toEqual(['advisor:Research', 'file_read']);
    expect(result.operations[0]?.fallbackOn).toEqual(['provider_error', 'unsupported_capability']);
    expect(result.operations[0]?.status).toBe('unavailable');
    expect(result.operations[0]?.contractStatus).toBe('unavailable');
    expect(result.operations[0]?.contract).toBeUndefined();
    expect(result.operations[1]?.engine?.name).toBe('Fallback');
    expect(JSON.stringify(result)).not.toContain('secret-key');
    expect(JSON.stringify(result)).not.toContain('Cannot access that file.');
  });

  it('reports the ordered Engine plan and fallback without topology authority', async () => {
    const inspector = new AgentRuntimeInspector();
    const result = await inspector.inspect({ agent, projectId: 'project-1' });
    expect(result.operations.map(({ engine }) => engine?.ref)).toEqual(['model-1', 'acp-1']);
    expect(result.operations[0]?.fallbackOn).toEqual(['provider_error', 'unsupported_capability']);
    expect(result.operations[1]?.fallbackOn).toEqual([]);
    expect(result.controller).toBe('generative');
  });

  it('redacts provider configuration from inspection output', async () => {
    const service = new ClosedConversationSessionService({
      queryAgentById: async () => agent,
    } as any);
    const result = await service.inspect({
      agentId: agent.id,
      projectId: agent.scopeProjectId,
    });
    expect(result.engines).toEqual([
      {
        type: 'model',
        id: 'model-1',
        name: 'Primary',
        capabilities: ['stream', 'tools'],
      },
      {
        type: 'acp',
        id: 'acp-1',
        name: 'Fallback',
        capabilities: ['stream', 'tools'],
      },
    ]);
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(JSON.stringify(result)).not.toContain('protected');
    expect(result.redacted).toBe(true);
  });

  it('captures a stable plan hash and changes it when Engine order changes', async () => {
    const service = new ClosedConversationSessionService({
      queryAgentById: async () => agent,
    } as any);
    const first = await service.effectivePlanHash(agent.id);
    const second = await service.effectivePlanHash(agent.id);
    const reversed = new ClosedConversationSessionService({
      queryAgentById: async () => ({
        ...agent,
        resolvedExecutionSequence: [...agent.resolvedExecutionSequence].reverse(),
      }),
    } as any);
    expect(second).toBe(first);
    expect(await reversed.effectivePlanHash(agent.id)).not.toBe(first);
  });

  it('reports choice engines as compatible decision controllers on explicit System 1 agents', async () => {
    const s1Agent = {
      ...agent,
      cognitiveKind: AgentCognitiveKind.SYSTEM_1,
      injectKnowledgeContext: true,
      toolCallPermissions: [{ tool: { name: 'file_read' } }, { advisorAgent: { name: 'Research' } }],
      resolvedExecutionSequence: [
        {
          type: 'model',
          id: 'jev-1',
          entity: { name: 'jev-latest', interactionKind: 'choice', supportsTools: true, supportsStreaming: false },
        },
      ],
    };
    const result = await new AgentRuntimeInspector().inspect({ agent: s1Agent, projectId: 'project-1' });
    expect(result.controller).toBe('decision');
    expect(result.knowledgeRetrieval).toBe(false);
    expect(result.hasSubagentRoute).toBe(false);
    expect(result.operations[0]?.status).toBe('compatible');
    expect(result.operations[0]?.contractStatus).toBe('available');
    expect(result.compatibilityDiagnostics).toEqual([]);
  });

  it('rejects inspection across Project ownership boundaries', async () => {
    await expect(
      new AgentRuntimeInspector().inspect({
        agent,
        projectId: 'another-project',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
