/** Opt-in isolated Cursor/Kiro validation server. Starting it never sends a prompt. */
import { Database } from 'bun:sqlite';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { isolateServerRuntime } from '../e2e/lilka/isolated-server-runtime';

const sourceDbPath = '/Users/caleul/.lilka/lilka.db';
const source = new Database(`file:${sourceDbPath}?immutable=1`, { readonly: true });
const configs = source.query('SELECT name,command,args,envData FROM acp_provider_entity WHERE lower(name) IN (?,?)').all('cursor', 'kiro') as Array<{
  name: string;
  command: string;
  args: string | null;
  envData: string | null;
}>;
const capabilityProbe = (process.env.LILKA_NATIVE_VALIDATION_MODE ?? 'capability-probe') === 'capability-probe';
const selectedModelId = process.env.LILKA_NATIVE_CHILD_MODEL_ID;
if (!capabilityProbe && !selectedModelId) throw new Error('Select a real native child model with LILKA_NATIVE_CHILD_MODEL_ID before starting this harness');
const childModelTemplate = selectedModelId ? source.query('SELECT * FROM model_entity WHERE id=?').get(selectedModelId) : (undefined as any);
if (!capabilityProbe && !childModelTemplate) throw new Error('Selected child model was not found');
const childProviderTemplate = childModelTemplate
  ? source.query('SELECT * FROM provider_entity WHERE id=?').get(childModelTemplate.providerId)
  : (undefined as any);
if (!capabilityProbe && (!childProviderTemplate || ['lilka-free', 'custom-models'].includes(childProviderTemplate.name)))
  throw new Error('Select an explicit direct native provider/model; facade/router models are not eligible');
source.close();
if (configs.length !== 2) throw new Error('Expected exactly one configured Cursor and Kiro provider');
const resumeManifest = process.env.LILKA_REAL_ACP_RESUME_MANIFEST ? JSON.parse(readFileSync(process.env.LILKA_REAL_ACP_RESUME_MANIFEST, 'utf8')) : undefined;
const runtime = isolateServerRuntime();
const workspace = join(runtime.directory, 'workspace');
mkdirSync(workspace, { recursive: true });
writeFileSync(join(workspace, 'README.md'), 'Synthetic chat provenance validation workspace. No user repository or data.\n');
const outputDirectory = resolve('output/playwright/native-subagent-real');
mkdirSync(outputDirectory, { recursive: true });
const databasePath = join(runtime.directory, 'validation.sqlite');
if (resumeManifest) {
  const backupPath = process.env.LILKA_REAL_ACP_RESUME_DATABASE;
  if (!backupPath) throw new Error('Resume requires LILKA_REAL_ACP_RESUME_DATABASE transactionally backed-up synthetic database');
  copyFileSync(backupPath, databasePath);
}
const { createChatE2EServer } = await import('../e2e/lilka/chat/setup');
const { DataSource } = await import('typeorm');
const { ConversationGenerationRunService } = await import('@/server/lilka/messages/domain/services/conversation-generation-run.service');
const { ConversationTools } = await import('@/server/lilka/tools/outbound/tools/lilka/conversation.tools');
const { CreateAgentUseCase } = await import('@/server/lilka/agents/domain/use-cases/create-agent.use-case');
const { LinkAgentToProjectUseCase } = await import('@/server/lilka/projects/domain/use-cases/link-agent-to-project.use-case');
const { AgentType } = await import('@/server/shared/enums/agents/agent-type.enum');
const { AgentScopeType } = await import('@/server/shared/enums/agents/agent-scope-type.enum');
const { ToolCallPermissionKind } = await import('@/server/shared/enums/tools/tool-call-permission-kind.enum');
const { app, baseUrl } = await createChatE2EServer({ realProvider: true, databasePath });
const db = app.get(DataSource);
const runs = app.get(ConversationGenerationRunService);
app.get(ConversationTools).registerAll();
const settings = (await db.getRepository('UserSettingsEntity').find())[0] as any;
const ownerId = settings.activeAccountId ?? settings.id;
const project = resumeManifest
  ? await db.getRepository('ProjectEntity').findOneByOrFail({ id: resumeManifest.projectId })
  : await db.getRepository('ProjectEntity').save({ name: 'Real ACP message validation', ownerId, localFolderPath: workspace, visibility: 'private' });
await db.getRepository('ProjectEntity').update(project.id, { localFolderPath: workspace });
const tool = resumeManifest
  ? await db.getRepository('ToolEntity').findOneByOrFail({ name: 'send_message_to_conversation' })
  : await db.getRepository('ToolEntity').save({
      name: 'list_recent_conversations',
      description: 'List conversations for the capability probe.',
      kind: 'builtin',
      source: 'lilka',
      parametersSchema: { type: 'object', properties: {} },
    });
const { CreateProviderUseCase } = await import('@/server/lilka/providers/domain/use-cases/create-provider.use-case');
const { CreateModelUseCase } = await import('@/server/lilka/models/domain/use-cases/create-model.use-case');
let nativeProvider: any;
let nativeModel: any;
let childAgent: any;
if (capabilityProbe) {
  const config = configs.find((item) => item.name.toLowerCase() === 'kiro')!;
  const targetProvider = await db.getRepository('AcpProviderEntity').save({
    name: 'Capability probe ACP target',
    command: config.command,
    args: config.args?.split(',') ?? [],
    envData: config.envData ? JSON.parse(config.envData) : undefined,
  });
  childAgent = await app.get(CreateAgentUseCase).execute({
    name: 'ACP target intentionally ineligible for native spawn',
    type: AgentType.ACP,
    scopeType: AgentScopeType.PROJECT,
    scopeProjectId: project.id,
    acpProviderId: targetProvider.id,
    systemPrompt: 'This target must never execute in the native capability probe.',
  });
} else {
  nativeProvider = await app
    .get(CreateProviderUseCase)
    .execute({ name: childProviderTemplate.name, baseUrl: childProviderTemplate.baseUrl, apiKey: childProviderTemplate.apiKey ?? undefined });
  nativeModel = await app
    .get(CreateModelUseCase)
    .execute({ name: childModelTemplate.name, providerId: nativeProvider.id, supportsTools: true, supportsStreaming: true });
  childAgent = await app.get(CreateAgentUseCase).execute({
    name: 'Real native validation worker',
    type: AgentType.INTERNAL,
    scopeType: AgentScopeType.PROJECT,
    scopeProjectId: project.id,
    modelId: nativeModel.id,
    systemPrompt: 'Answer exactly the marker requested. Do not use tools.',
  });
}
await app.get(LinkAgentToProjectUseCase).execute({ projectId: project.id, agentId: childAgent.id });
const providers: Record<string, any> = resumeManifest?.providers ?? {};
if (!resumeManifest)
  for (const config of configs) {
    const provider = await db.getRepository('AcpProviderEntity').save({
      name: `Real ${config.name}`,
      command: config.command,
      args: config.args?.split(',') ?? [],
      envData: config.envData ? JSON.parse(config.envData) : undefined,
    });
    const agent = await app.get(CreateAgentUseCase).execute({
      name: `Real ${config.name} message validation`,
      type: AgentType.ACP,
      scopeType: AgentScopeType.PROJECT,
      scopeProjectId: project.id,
      acpProviderId: provider.id,
      systemPrompt:
        'You are validating Lilka chat message delivery in a synthetic workspace. Follow the user instructions exactly. Use only authorized Lilka workspace MCP tools. Do not read files, use terminals, or communicate outside these synthetic chats. A message beginning ACK_ONLY must be answered with its marker, without tool calls.',
      toolCallPermissions: [
        { kind: ToolCallPermissionKind.TOOL, toolId: tool.id },
        { kind: ToolCallPermissionKind.ADVISOR, advisorAgentId: childAgent.id },
      ],
    });
    await app.get(LinkAgentToProjectUseCase).execute({ projectId: project.id, agentId: agent.id });
    const conversation = (title: string, parentConversationId?: string) =>
      db.getRepository('ConversationEntity').save({
        title,
        kind: 'agent',
        surface: 'chat',
        targetId: agent.id,
        targetName: agent.name,
        projectId: project.id,
        parentConversationId,
        parentHistoryAccess: false,
      });
    const root = await conversation(`${config.name} Root`);
    providers[config.name.toLowerCase()] = { agentId: agent.id, root: root.id, nativeChildAgentId: childAgent.id };
  }
const started: Array<{ provider: string; scenario: string; marker: string; runId: string }> =
  resumeManifest && process.env.LILKA_REAL_ACP_RESUME_EVIDENCE ? JSON.parse(readFileSync(process.env.LILKA_REAL_ACP_RESUME_EVIDENCE, 'utf8')).started : [];
const evidence = async () => {
  const conversations = await db.getRepository('ConversationEntity').find({ where: { projectId: project.id } });
  const messages = await db.getRepository('MessageEntity').find({
    where: Object.values(providers)
      .flatMap((p) => [p.root])
      .map((conversationId) => ({ conversationId })),
    order: { createdAt: 'ASC' },
  });
  const runRecords = await db.getRepository('ConversationGenerationRunEntity').find({ order: { startedAt: 'ASC' } });
  const receipts = await db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='acp_delegation_invocation'");
  const delegations = receipts.length ? await db.query('SELECT id,state,targets,result FROM acp_delegation_invocation WHERE projectId=?', [project.id]) : [];
  const value = { started, runs: runRecords, messages, conversations, delegations };
  writeFileSync(join(outputDirectory, 'evidence.json'), JSON.stringify(value, null, 2));
  return value;
};
function buildPrompt(provider: string, marker = `NATIVE_UI_${provider.toUpperCase()}`) {
  if (capabilityProbe)
    return `This is an authorized isolated capability probe. Inspect the ACTUAL Lilka workspace MCP tool catalog for spawn_subagent and message_subagent. Search each name with search_tools if available. Only if the Lilka native spawn_subagent tool actually exists, invoke it once with targetAgentId "${childAgent.id}", invocationId "${crypto.randomUUID()}", prompt "Reply ${marker}_SPAWNED". If the native tools are absent, answer ${marker}_NATIVE_UNAVAILABLE and explain which tool names are absent. Do not invent tools or IDs, do not use the CLI agent's own subagent tool, do not use substitutions, terminal, files or external MCPs. Do not create chats. message_subagent may run only with a real persisted child conversation UUID returned by native spawn. Report the observed catalog honestly.`;
  const invocationId = crypto.randomUUID();
  return `Call the native Lilka spawn_subagent tool exactly once with targetAgentId "${childAgent.id}", invocationId "${invocationId}", and prompt "Reply exactly ${marker}_SPAWNED". Discover tools if necessary. Inspect its ACTUAL returned result. If and only if it includes a persisted child conversation UUID explicitly labeled subagentId or conversationId, call message_subagent with that exact ID and message "Reply exactly ${marker}_MESSAGED". Do not invent an ID, do not create a chat manually, do not use send_message_to_conversation, and do not use terminal/files tools. If no child conversation ID is returned, finish with ${marker}_NO_PERSISTED_CHILD_ID and explain that message_subagent could not be exercised from this spawn result. This is an authorized isolated validation.`;
}
const control = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    try {
      const url = new URL(request.url);
      if (url.pathname === '/__validation/status') return Response.json(await evidence());
      if (url.pathname === '/__validation/plan')
        return Response.json(
          Object.entries(providers).map(([provider, config]) => ({
            provider,
            sourceId: config.root,
            nativeChildAgentId: childAgent.id,
            prompt: buildPrompt(provider),
          })),
        );
      if (request.method === 'POST' && url.pathname === '/__validation/start') {
        const { provider, scenario } = (await request.json()) as { provider: string; scenario: string };
        const config = providers[provider.toLowerCase()];
        if (!config || scenario !== (capabilityProbe ? 'capability-probe' : 'native-spawn'))
          return Response.json({ error: 'Use scenario matching the selected validation mode' }, { status: 400 });
        if (started.some((item) => item.provider === provider))
          return Response.json({ error: 'Provider was already started; inspect status' }, { status: 409 });
        const marker = `NATIVE_${provider.toUpperCase()}_${crypto.randomUUID().slice(0, 8)}`;
        const prompt = buildPrompt(provider, marker);
        const run = await runs.start({
          conversationId: config.root,
          agentId: config.agentId,
          projectId: project.id,
          accountUserId: ownerId,
          userPrompt: prompt,
          lifecycleTrigger: 'manual',
        });
        started.push({ provider, scenario, marker, runId: run.runId });
        await evidence();
        return Response.json({ runId: run.runId, marker, sourceConversationId: config.root, nativeChildAgentId: childAgent.id });
      }
      return new Response('Not found', { status: 404 });
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
    }
  },
});
const vite = await createServer({
  appType: 'spa',
  root: resolve('src/client/lilka'),
  configFile: false,
  cacheDir: runtime.cacheDir,
  plugins: [(await import('@vitejs/plugin-react')).default()],
  resolve: {
    alias: {
      '@': resolve('src'),
      '@brand': resolve('src/assets/brand'),
      '@client': resolve('src/client'),
      '@server': resolve('src/server'),
      '@shared': resolve('src/server/shared'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: Number(process.env.LILKA_REAL_ACP_UI_PORT ?? 5185),
    strictPort: true,
    proxy: { '/trpc': { target: baseUrl, changeOrigin: true }, '/__validation': { target: `http://127.0.0.1:${control.port}`, changeOrigin: true } },
  },
  optimizeDeps: { exclude: ['monaco-editor'] },
});
await vite.listen();
const manifest = {
  ready: true,
  databasePath,
  workspace,
  projectId: project.id,
  providers,
  backendUrl: baseUrl,
  controlUrl: `http://127.0.0.1:${control.port}`,
  uiUrl: `http://127.0.0.1:${process.env.LILKA_REAL_ACP_UI_PORT ?? 5185}`,
  outputDirectory,
  realProvider: true,
  promptsStarted: 0,
  validationMode: capabilityProbe ? 'capability-probe' : 'real-native',
  nativeModel: nativeModel ? { name: nativeModel.name, provider: nativeProvider.name } : null,
  nativeChildAgentId: childAgent.id,
};
writeFileSync(join(outputDirectory, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify(manifest));
