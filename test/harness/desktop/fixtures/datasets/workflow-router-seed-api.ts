import path from 'node:path';
import { seedQualitySmoke } from './seed-api';

const agentConfig = (projectId: string, modelId: string, name: string) => ({
  name,
  description: 'Deterministic local workflow/router fixture',
  type: 'internal',
  scopeType: 'project',
  scopeProjectId: projectId,
  modelId,
  executionSequence: [{ type: 'model', id: modelId }],
  systemPrompt: 'Follow the deterministic fixture instructions and declared workflow routing tools.',
  toolCallPermissions: [],
  knowledgeLabIds: [],
  injectSkillMarkdown: false,
  injectKnowledgeContext: false,
  injectProjectMemory: false,
  injectUserMemory: false,
  fallbackModelIds: [],
  fallbackAcpProviderIds: [],
});
export async function seedWorkflowQuality({ client, workspace, modelFixture }: { client: any; workspace: string; modelFixture: { baseUrl: string } }) {
  const base = await seedQualitySmoke({ client, workspace, modelFixture });
  const secondModel = await client.modelRouter.createModel.mutate({
    providerId: base.providerId,
    name: 'fixture-workflow-step-2',
    supportsTools: true,
    supportsStreaming: true,
    contextWindow: 32768,
  });
  const secondAgent = await client.agentRouter.createAgent.mutate(agentConfig(base.projectId, secondModel.id, 'Fixture workflow second agent'));
  const agency = await client.lineRouter.createLine.mutate({
    name: `Fixture workflow ${path.basename(workspace)}`,
    description: 'Two real model steps and explicit server-acknowledged terminal routing.',
    projectId: base.projectId,
    outputFormat: 'txt',
  });
  const terminals = await client.stationRouter.queryStationsByLine.query(agency.id);
  const finals = terminals.filter((step: any) => step.stepKind === 'final');
  if (finals.length !== 1) throw new Error('WORKFLOW_FIXTURE_FINAL_STEP_MISSING');
  const first = await client.stationRouter.createStation.mutate({
    agencyId: agency.id,
    agentId: base.http.agentId,
    name: 'Fixture workflow first step',
    stepKind: 'normal',
    maxRetries: 1,
  });
  const second = await client.stationRouter.createStation.mutate({
    agencyId: agency.id,
    agentId: secondAgent.id,
    name: 'Fixture workflow second step',
    stepKind: 'normal',
    maxRetries: 1,
  });
  await client.stationRouter.updateStation.mutate({ id: first.id, allowedNextStepIds: [second.id] });
  await client.stationRouter.updateStation.mutate({ id: second.id, allowedNextStepIds: [finals[0].id] });
  await client.lineRouter.updateLine.mutate({ id: agency.id, entryStepId: first.id });
  return { ...base, agencyId: agency.id, firstStepId: first.id, secondStepId: second.id, finalStepId: finals[0].id };
}
export async function seedRouterQuality({ client, workspace, modelFixture }: { client: any; workspace: string; modelFixture: { baseUrl: string } }) {
  const base = await seedQualitySmoke({ client, workspace, modelFixture: { ...modelFixture, modelName: 'fixture-router-candidate-1' } });
  const concrete = [];
  for (const name of ['fixture-router-candidate-2', 'fixture-router-judge', 'fixture-router-synthesis'])
    concrete.push(
      await client.modelRouter.createModel.mutate({ providerId: base.providerId, name, supportsTools: true, supportsStreaming: true, contextWindow: 32768 }),
    );
  const router = await client.modelRouter.saveCustomModel.mutate({
    name: `Fixture Router ${path.basename(workspace)}`,
    routerConfig: {
      version: 1,
      candidates: [
        { type: 'model', id: base.modelId },
        { type: 'model', id: concrete[0].id },
      ],
      decisionModel: { type: 'model', id: concrete[1].id },
      synthesisModel: { type: 'model', id: concrete[2].id },
      mode: 'synthesize',
      criteria: 'Preserve both deterministic fixture candidate results.',
      timeoutMs: 60000,
      decisionTimeoutMs: 60000,
      maxOutputTokens: 1024,
    },
  });
  const agent = await client.agentRouter.createAgent.mutate(agentConfig(base.projectId, router.id, 'Fixture multi-engine Router agent'));
  const conversation = await client.conversationRouter.createConversation.mutate({
    title: 'Fixture Router conversation',
    kind: 'agent',
    surface: 'chat',
    targetId: agent.id,
    projectId: base.projectId,
  });
  return {
    ...base,
    routerModelId: router.id,
    candidateModelIds: [base.modelId, concrete[0].id],
    decisionModelId: concrete[1].id,
    synthesisModelId: concrete[2].id,
    routerAgentId: agent.id,
    routerConversationId: conversation.id,
  };
}
