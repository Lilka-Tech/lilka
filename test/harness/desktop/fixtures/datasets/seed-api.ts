import { isAbsolute } from 'node:path';
import type { SkillFixture } from './skills-data';

type Mutation = { mutate(input: Record<string, unknown>): Promise<{ id: string }> };
export interface SeedClient {
  projectRouter: { createProject: Mutation; linkAgent?: Mutation };
  providerRouter: { createProvider: Mutation };
  modelRouter: { createModel: Mutation };
  agentRouter: { createAgent: Mutation };
  conversationRouter: { createConversation: Mutation };
  acpRouter?: { createAcpProvider: Mutation };
  skillRouter?: { createSkill: Mutation };
}
export interface AcpSeedFixture {
  command: string;
  args?: string[];
  envData?: Record<string, string>;
}
function loopback(baseUrl: string) {
  const url = new URL(baseUrl);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password || !url.port) throw new Error('SEED_FIXTURE_MUST_BE_LOOPBACK');
}
function identity(value: { id: string }, kind: string) {
  if (!value || typeof value.id !== 'string' || !value.id) throw new Error(`SEED_${kind}_MISSING_ID`);
  return value.id;
}

/** Uses only the normal mutation API; caller supplies the isolated run's authenticated client. */
export async function seedQualitySmoke({
  client,
  workspace,
  modelFixture,
  acpFixture,
}: {
  client: SeedClient;
  workspace: string;
  modelFixture: { baseUrl: string; apiKey?: string; modelName?: string };
  acpFixture?: AcpSeedFixture;
}) {
  loopback(modelFixture.baseUrl);
  if (!isAbsolute(workspace)) throw new Error('SEED_WORKSPACE_MUST_BE_ABSOLUTE');
  if (acpFixture && (!isAbsolute(acpFixture.command) || !client.acpRouter)) throw new Error('SEED_ACP_COMMAND_OR_ROUTER_INVALID');
  const projectId = identity(
    await client.projectRouter.createProject.mutate({ name: `Desktop fixture project (${workspace.split('/').at(-1)})`, localFolderPath: workspace }),
    'PROJECT',
  );
  const providerId = identity(
    await client.providerRouter.createProvider.mutate({
      name: 'desktop-http-fixture',
      baseUrl: modelFixture.baseUrl,
      apiKey: modelFixture.apiKey ?? 'fixture-only',
      billingMode: 'local',
    }),
    'PROVIDER',
  );
  const modelId = identity(
    await client.modelRouter.createModel.mutate({
      providerId,
      name: modelFixture.modelName ?? 'fixture-model',
      supportsTools: true,
      supportsStreaming: true,
      contextWindow: 32_768,
    }),
    'MODEL',
  );
  const common = {
    scopeType: 'project',
    scopeProjectId: projectId,
    systemPrompt: 'Follow the deterministic desktop fixture scenario. Do not use undeclared tools.',
    description: 'Local deterministic desktop harness agent.',
    acpOptions: null,
    toolCallPermissions: [],
    knowledgeLabIds: [],
    injectSkillMarkdown: false,
    injectKnowledgeContext: false,
    injectProjectMemory: false,
    injectUserMemory: false,
    fallbackModelIds: [],
    fallbackAcpProviderIds: [],
  };
  const httpAgentId = identity(
    await client.agentRouter.createAgent.mutate({
      ...common,
      name: 'Fixture HTTP agent',
      type: 'internal',
      modelId,
      executionSequence: [{ type: 'model', id: modelId }],
    }),
    'AGENT',
  );
  const conversation = async (agentId: string, label: string) =>
    identity(
      await client.conversationRouter.createConversation.mutate({ title: label, kind: 'agent', surface: 'chat', targetId: agentId, projectId }),
      'CONVERSATION',
    );
  const http = { agentId: httpAgentId, conversationId: await conversation(httpAgentId, 'Fixture HTTP conversation') };
  let acp: { agentId: string; conversationId: string } | undefined;
  if (acpFixture) {
    const acpProviderId = identity(
      await client.acpRouter!.createAcpProvider.mutate({
        name: 'Desktop ACP fixture',
        command: acpFixture.command,
        args: acpFixture.args ?? [],
        envData: acpFixture.envData ?? {},
      }),
      'ACP_PROVIDER',
    );
    const agentId = identity(
      await client.agentRouter.createAgent.mutate({
        ...common,
        name: 'Fixture ACP agent',
        type: 'acp',
        acpProviderId,
        executionSequence: [{ type: 'acp', id: acpProviderId }],
      }),
      'ACP_AGENT',
    );
    acp = { agentId, conversationId: await conversation(agentId, 'Fixture ACP conversation') };
  }
  return { projectId, providerId, modelId, http, ...(acp ? { acp } : {}) };
}

/** Bounded sequential API seeding; returned IDs are server IDs, not deterministic manifest IDs. */
export async function seedSkillsViaApi({ client, projectId, skills }: { client: Pick<SeedClient, 'skillRouter'>; projectId: string; skills: SkillFixture[] }) {
  if (!client.skillRouter) throw new Error('SEED_SKILL_ROUTER_REQUIRED');
  const ids: string[] = [];
  for (const skill of skills) {
    const created = await client.skillRouter.createSkill.mutate({
      projectId,
      name: skill.name,
      description: skill.description,
      files: skill.files.map(({ path, content }) => ({ path, content })),
    });
    ids.push(identity(created, 'SKILL'));
  }
  return ids;
}
