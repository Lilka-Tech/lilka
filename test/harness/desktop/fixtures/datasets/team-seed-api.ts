import { isAbsolute } from 'node:path';

/** Normal public mutations only. No direct repositories or generation overrides. */
export async function seedTeamQualitySmoke({
  client,
  workspace,
  modelFixture,
  reuseModelId,
  modelContextWindow = 32768,
}: {
  client: any;
  workspace: string;
  modelFixture: { baseUrl: string; apiKey?: string };
  reuseModelId?: string;
  modelContextWindow?: number;
}) {
  if (!Number.isSafeInteger(modelContextWindow) || modelContextWindow <= 0) throw new Error('TEAM_SEED_CONTEXT_WINDOW_INVALID');
  const url = new URL(modelFixture.baseUrl);
  if (!isAbsolute(workspace) || url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port) throw new Error('TEAM_SEED_ISOLATION_REQUIRED');
  const tools = await client.toolRouter.queryTools.query();
  if (!Array.isArray(tools)) throw new Error('TEAM_TOOL_CATALOG_INVALID');
  const permissions = ['spawn_subagent_team', 'spawn_subagent'].map((name) => {
    const matches = tools.filter((tool: any) => tool.name === name);
    if (matches.length !== 1) throw new Error(`TEAM_TOOL_MISSING_OR_AMBIGUOUS:${name}`);
    return { kind: 'tool', toolId: matches[0].id };
  });
  const project = await client.projectRouter.createProject.mutate({
    name: `Fixture team project (${workspace.split('/').at(-1)})`,
    localFolderPath: workspace,
  });
  const provider = reuseModelId
    ? null
    : await client.providerRouter.createProvider.mutate({
        name: 'team-http-fixture',
        baseUrl: modelFixture.baseUrl,
        apiKey: modelFixture.apiKey ?? 'fixture-only',
        billingMode: 'local',
      });
  const model = reuseModelId
    ? { id: reuseModelId }
    : await client.modelRouter.createModel.mutate({
        providerId: provider!.id,
        name: 'fixture-team-model',
        supportsTools: true,
        supportsStreaming: true,
        contextWindow: modelContextWindow,
      });
  const agent = await client.agentRouter.createAgent.mutate({
    name: 'Fixture team parent',
    description: 'Deterministic local team boundary',
    type: 'internal',
    scopeType: 'project',
    scopeProjectId: project.id,
    modelId: model.id,
    executionSequence: [{ type: 'model', id: model.id }],
    systemPrompt: 'Use the authorized team tool for the fixture objective.',
    toolCallPermissions: permissions,
    knowledgeLabIds: [],
    injectSkillMarkdown: false,
    injectKnowledgeContext: false,
    injectProjectMemory: false,
    injectUserMemory: false,
    fallbackModelIds: [],
    fallbackAcpProviderIds: [],
  });
  const conversation = await client.conversationRouter.createConversation.mutate({
    title: 'Fixture team parent',
    kind: 'agent',
    surface: 'chat',
    targetId: agent.id,
    projectId: project.id,
  });
  return { projectId: project.id, agentId: agent.id, conversationId: conversation.id, modelId: model.id };
}
