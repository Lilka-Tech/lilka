import { expect, it } from 'bun:test';
import { AgentResponseSchema, CreateAgentSchema, UpdateAgentSchema } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { PortableAgentConfigSchema } from '@/server/shared/portable/portable-resource.schemas';
import { AgentSnapshotSchema, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

const removed = {
  cognitivePolicy: { routes: {} },
  runtimeProfile: 'custom',
  runtimeBehaviorOverrides: {},
  executionStrategy: 'system_2_only',
  decisionModelId: '00000000-0000-4000-8000-000000000001',
  decisionMode: 'authority',
  decisionPolicy: {},
};

it('rejects removed topology fields from Agent create, update, response and portable contracts', () => {
  expect(CreateAgentSchema.safeParse({ name: 'Legacy', ...removed }).success).toBe(false);
  expect(UpdateAgentSchema.safeParse({ id: '00000000-0000-4000-8000-000000000002', ...removed }).success).toBe(false);
  expect(
    PortableAgentConfigSchema.safeParse({
      backendRequirements: [],
      modelRequirements: [],
      skillRefs: [],
      mcpRefs: [],
      toolRefs: [],
      skillUseMode: 'direct',
      mcpUseMode: 'direct',
      toolUseMode: 'direct',
      toolExecutionMode: 'sync',
      executionSequence: [],
      generation: {},
      ...removed,
    }).success,
  ).toBe(false);
  expect(
    AgentSnapshotSchema.safeParse({
      ref: 'agent:legacy',
      name: 'Legacy',
      description: '',
      type: 'internal',
      toolUseMode: 'direct',
      skillUseMode: 'direct',
      mcpUseMode: 'direct',
      toolExecutionMode: 'sync',
      toolPermissionRefs: [],
      mcpRefs: [],
      skillRefs: [],
      ...removed,
    }).success,
  ).toBe(false);
});

it('rejects removed topology keys in Agent responses and Project snapshots', () => {
  const response = {
    id: '00000000-0000-4000-8000-000000000002',
    type: 'internal',
    name: 'Legacy',
    description: '',
    toolUseMode: 'direct',
    skillUseMode: 'direct',
    mcpUseMode: 'direct',
    toolExecutionMode: 'sync',
    scopeType: 'global',
    executionSequence: [],
    contextStrategy: 'sliding-window',
    knowledgeLabIds: [],
    knowledgeLabs: [],
    injectSkillMarkdown: false,
    injectKnowledgeContext: false,
    ...removed,
  };
  expect(AgentResponseSchema.safeParse(response).success).toBe(false);
  expect(ProjectSnapshotSchema.safeParse({ decisionModels: [] }).success).toBe(false);
});
