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
source.close();
if (configs.length !== 2) throw new Error('Expected exactly one configured Cursor and Kiro provider');
const resumeManifest = process.env.LILKA_REAL_ACP_RESUME_MANIFEST ? JSON.parse(readFileSync(process.env.LILKA_REAL_ACP_RESUME_MANIFEST, 'utf8')) : undefined;
const runtime = isolateServerRuntime();
const workspace = join(runtime.directory, 'workspace');
mkdirSync(workspace, { recursive: true });
writeFileSync(join(workspace, 'README.md'), 'Synthetic chat provenance validation workspace. No user repository or data.\n');
const outputDirectory = resolve(process.env.LILKA_REAL_ACP_OUTPUT_DIR ?? 'output/playwright/conversation-messages-real');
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
if (!resumeManifest) {
  await db.getRepository('UserSettingsEntity').update(settings.id, { activeAccountId: null });
  settings.activeAccountId = null;
}
const ownerId = settings.activeAccountId ?? settings.id;
const project = resumeManifest
  ? await db.getRepository('ProjectEntity').findOneByOrFail({ id: resumeManifest.projectId })
  : await db.getRepository('ProjectEntity').save({ name: 'Real ACP message validation', ownerId, localFolderPath: workspace, visibility: 'private' });
await db.getRepository('ProjectEntity').update(project.id, { localFolderPath: workspace });
const tool = resumeManifest
  ? await db.getRepository('ToolEntity').findOneByOrFail({ name: 'send_message_to_conversation' })
  : await db.getRepository('ToolEntity').save({
      name: 'send_message_to_conversation',
      description: 'Send a message to another chat in this project.',
      kind: 'builtin',
      source: 'lilka',
      parametersSchema: {
        type: 'object',
        properties: { conversationId: { type: 'string' }, message: { type: 'string' } },
        required: ['conversationId', 'message'],
      },
    });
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
      toolCallPermissions: [{ kind: ToolCallPermissionKind.TOOL, toolId: tool.id }],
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
    const side = await conversation(`${config.name} Side`, root.id);
    const subagent = await conversation(`${config.name} Subagent`, root.id);
    providers[config.name.toLowerCase()] = { agentId: agent.id, root: root.id, side: side.id, subagent: subagent.id };
  }
const started: Array<{ provider: string; scenario: string; marker: string; runId: string }> =
  resumeManifest && process.env.LILKA_REAL_ACP_RESUME_EVIDENCE ? JSON.parse(readFileSync(process.env.LILKA_REAL_ACP_RESUME_EVIDENCE, 'utf8')).started : [];
const evidence = async () => {
  const messages = await db.getRepository('MessageEntity').find({
    where: Object.values(providers)
      .flatMap((p) => [p.root, p.side, p.subagent])
      .map((conversationId) => ({ conversationId })),
    order: { createdAt: 'ASC' },
  });
  const runRecords = await db.getRepository('ConversationGenerationRunEntity').find({ order: { startedAt: 'ASC' } });
  const value = { started, runs: runRecords, messages };
  writeFileSync(join(outputDirectory, 'evidence.json'), JSON.stringify(value, null, 2));
  return value;
};
const control = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    try {
      const url = new URL(request.url);
      if (url.pathname === '/__validation/status') return Response.json(await evidence());
      if (url.pathname === '/__validation/plan') {
        const plans = Object.entries(providers).flatMap(([provider, config]) =>
          Object.entries({
            'root-to-side': ['root', 'side'],
            'side-to-root': ['side', 'root'],
            'root-to-subagent': ['root', 'subagent'],
            'subagent-to-root': ['subagent', 'root'],
          }).map(([scenario, [from, to]]) => {
            const marker = `REAL_UI_${provider.toUpperCase()}_${scenario.replaceAll('-', '_').toUpperCase()}`;
            return {
              provider,
              scenario,
              sourceId: config[from],
              targetId: config[to],
              marker,
              prompt: `Call the authorized send_message_to_conversation tool exactly once with conversationId "${config[to]}" and message "ACK_ONLY ${marker}: Reply exactly ${marker}_RECEIVED without using tools.". You may discover with search_tools and execute with execute_tool. After successful delivery reply exactly ${marker}_SENT. Do not use other tools or send elsewhere.`,
            };
          }),
        );
        return Response.json(plans);
      }
      if (request.method === 'POST' && url.pathname === '/__validation/start') {
        const { provider, scenario } = (await request.json()) as { provider: string; scenario: string };
        const config = providers[provider.toLowerCase()];
        const routes: Record<string, [string, string]> = {
          'root-to-side': ['root', 'side'],
          'side-to-root': ['side', 'root'],
          'root-to-subagent': ['root', 'subagent'],
          'subagent-to-root': ['subagent', 'root'],
        };
        if (!config || !routes[scenario.replace(/-verified$/, '')]) return Response.json({ error: 'Unknown provider or scenario' }, { status: 400 });
        if (started.some((item) => item.provider === provider && item.scenario === scenario))
          return Response.json({ error: 'Scenario already started; inspect status' }, { status: 409 });
        const [from, to] = routes[scenario.replace(/-verified$/, '')];
        const marker = `REAL_${provider.toUpperCase()}_${scenario.replaceAll('-', '_').toUpperCase()}_${crypto.randomUUID().slice(0, 8)}`;
        const prompt = `Call the authorized send_message_to_conversation tool exactly once with conversationId "${config[to]}" and message "ACK_ONLY ${marker}: Reply exactly ${marker}_RECEIVED without using tools.". You may discover the tool with search_tools and execute it with execute_tool. Do not send to any other chat. After successful delivery reply exactly ${marker}_SENT. This action is authorized in this isolated test.`;
        const run = await runs.start({
          conversationId: config[from],
          agentId: config.agentId,
          projectId: project.id,
          accountUserId: ownerId,
          userPrompt: prompt,
          lifecycleTrigger: 'manual',
        });
        started.push({ provider, scenario, marker, runId: run.runId });
        await evidence();
        return Response.json({ runId: run.runId, marker, sourceConversationId: config[from], targetConversationId: config[to] });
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
    port: Number(process.env.LILKA_REAL_ACP_UI_PORT ?? 5184),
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
  uiUrl: `http://127.0.0.1:${process.env.LILKA_REAL_ACP_UI_PORT ?? 5184}`,
  outputDirectory,
  realProvider: true,
  promptsStarted: 0,
};
writeFileSync(join(outputDirectory, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify(manifest));
