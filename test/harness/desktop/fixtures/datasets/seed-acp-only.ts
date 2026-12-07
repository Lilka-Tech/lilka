import { isAbsolute } from 'node:path';
/** Normal API seed with no unused HTTP provider/model or private overrides. */
export async function seedAcpOnly({
  client,
  workspace,
  acpFixture,
}: {
  client: any;
  workspace: string;
  acpFixture: { command: string; args: string[]; envData?: Record<string, string> };
}) {
  if (!isAbsolute(workspace) || !isAbsolute(acpFixture.command)) throw Error('ACP_ONLY_SEED_PRIVATE_ABSOLUTE_INPUT_REQUIRED');
  const project = await client.projectRouter.createProject.mutate({ name: `ACP crash fixture (${workspace.split('/').at(-1)})`, localFolderPath: workspace });
  const provider = await client.acpRouter.createAcpProvider.mutate({
    name: 'Owned crash ACP fixture',
    command: acpFixture.command,
    args: acpFixture.args,
    envData: acpFixture.envData ?? {},
  });
  const agent = await client.agentRouter.createAgent.mutate({
    name: 'Owned crash ACP agent',
    description: 'Deterministic private ACP crash fixture.',
    type: 'acp',
    scopeType: 'project',
    scopeProjectId: project.id,
    systemPrompt: 'Follow the explicit fixture script.',
    acpProviderId: provider.id,
    executionSequence: [{ type: 'acp', id: provider.id }],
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
  const conversation = await client.conversationRouter.createConversation.mutate({
    title: 'Owned ACP crash conversation',
    kind: 'agent',
    surface: 'chat',
    targetId: agent.id,
    projectId: project.id,
  });
  for (const item of [project, provider, agent, conversation]) if (!item?.id) throw Error('ACP_ONLY_SEED_MISSING_ID');
  return { projectId: project.id, acp: { agentId: agent.id, conversationId: conversation.id } };
}
