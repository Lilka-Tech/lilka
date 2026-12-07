/** Normal API seed; payloads checked against actual DTO schemas. */
import path from 'node:path';

const id = (x, label) => {
  if (!x?.id) throw Error(`ACP_LOCAL_SEED_${label}`);
  return x.id;
};
const common = (projectId) => ({
  scopeType: 'project',
  scopeProjectId: projectId,
  systemPrompt: 'Follow only the explicit private fixture.',
  description: 'Private ACP lifecycle fixture.',
  toolCallPermissions: [],
  knowledgeLabIds: [],
  injectSkillMarkdown: false,
  injectKnowledgeContext: false,
  injectProjectMemory: false,
  injectUserMemory: false,
  fallbackModelIds: [],
  fallbackAcpProviderIds: [],
  acpOptions: null,
});
export async function seedAcpLocal({ client, workspace, fixture, label = 'ACP local', modelFixture, modelContextWindow = 32768 }) {
  if (!Number.isSafeInteger(modelContextWindow) || modelContextWindow <= 0) throw Error('ACP_LOCAL_MODEL_CONTEXT_WINDOW_INVALID');
  if (!path.isAbsolute(workspace) || !path.isAbsolute(fixture.command)) throw Error('ACP_LOCAL_PRIVATE_ABSOLUTE_INPUTS');
  if (modelFixture) {
    const u = new URL(modelFixture.baseUrl);
    if (u.protocol !== 'http:' || u.hostname !== '127.0.0.1' || !u.port || u.username || u.password) throw Error('ACP_LOCAL_MODEL_LOOPBACK_ONLY');
  }
  const projectId = id(
    await client.projectRouter.createProject.mutate({
      name: `${label} ${path.basename(workspace)}`,
      localFolderPath: workspace,
    }),
    'PROJECT',
  );
  const providerId = id(
    await client.acpRouter.createAcpProvider.mutate({
      name: label,
      command: fixture.command,
      args: fixture.args,
      envData: {},
    }),
    'ACP',
  );
  let modelId;
  if (modelFixture) {
    const url = new URL(modelFixture.baseUrl);
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || url.username || url.password) throw Error('ACP_LOCAL_MODEL_LOOPBACK_ONLY');
    const httpProviderId = id(
      await client.providerRouter.createProvider.mutate({
        name: 'desktop-http-fixture',
        baseUrl: modelFixture.baseUrl,
        apiKey: 'fixture-only',
        billingMode: 'local',
      }),
      'HTTP',
    );
    modelId = id(
      await client.modelRouter.createModel.mutate({
        providerId: httpProviderId,
        name: 'fixture-model',
        supportsTools: true,
        supportsStreaming: true,
        contextWindow: modelContextWindow,
      }),
      'MODEL',
    );
  }
  const sequence = [{ type: 'acp', id: providerId }, ...(modelId ? [{ type: 'model', id: modelId }] : [])];
  const agentId = id(
    await client.agentRouter.createAgent.mutate({
      ...common(projectId),
      name: label,
      type: 'acp',
      acpProviderId: providerId,
      executionSequence: sequence,
    }),
    'AGENT',
  );
  const conversation = async (suffix) =>
    id(
      await client.conversationRouter.createConversation.mutate({
        title: `${label} ${suffix}`,
        kind: 'agent',
        surface: 'chat',
        targetId: agentId,
        projectId,
      }),
      'CONVERSATION',
    );
  return {
    projectId,
    providerId,
    modelId,
    agentId,
    conversationId: await conversation('main'),
    conversation,
    scope: (conversationId) => ({ projectId, conversationId, agentId, workspaceCwd: workspace }),
  };
}
export async function seedCustomMixedSequence({ client, projectId, providerId, modelId, label = 'Mixed fallback sequence' }) {
  if (!providerId || !modelId) throw Error('ACP_LOCAL_SEQUENCE_REQUIRES_CONCRETE_IDS');
  const customModel = await client.modelRouter.saveCustomModel.mutate({
    name: label,
    executionSequence: [
      { type: 'acp', id: providerId },
      { type: 'model', id: modelId },
    ],
  });
  const agent = await client.agentRouter.createAgent.mutate({
    ...common(projectId),
    name: label,
    type: 'internal',
    modelId: customModel.id,
    executionSequence: [{ type: 'model', id: customModel.id }],
  });
  return {
    customModelId: customModel.id,
    agentId: agent.id,
    tier: 'normal-api-custom-execution-sequence-not-router',
  };
}
export function acpProviderWorkIdentity(events) {
  const counts = new Map();
  for (const event of events) {
    if (
      event.type !== 'ready' &&
      event.type !== 'turn-request' &&
      !(event.type === 'request' && ['initialize', 'authenticate', 'session/new', 'session/prompt'].includes(event.method))
    )
      continue;
    const identity = JSON.stringify([event.type, event.pid, event.role, event.method, event.id, event.token, event.sessionId, event.turnIndex]);
    counts.set(identity, (counts.get(identity) ?? 0) + 1);
  }
  return JSON.stringify([...counts].sort(([a], [b]) => a.localeCompare(b)));
}
export async function assertRouterRejectsAcpParticipant({ client, providerId, modelId, fixtureEvents }) {
  const before = acpProviderWorkIdentity(fixtureEvents);
  let failure;
  try {
    await client.modelRouter.saveCustomModel.mutate({
      name: 'Unsupported ACP Router candidate',
      routerConfig: {
        version: 1,
        candidates: [{ type: 'acp', id: providerId }],
        decisionModel: { type: 'model', id: modelId },
        mode: 'select',
        criteria: 'Invalid by explicit model-only schema.',
        timeoutMs: 1000,
        decisionTimeoutMs: 1000,
        maxOutputTokens: 128,
      },
    });
  } catch (error) {
    failure = error;
  }
  if (!failure || acpProviderWorkIdentity(fixtureEvents) !== before) throw Error('ROUTER_ACP_NEGATIVE_CONTRACT_FAILED');
  return {
    status: 'passed',
    kind: 'negative-model-only-router-contract',
    dispatched: 0,
    error: failure.message,
  };
}
