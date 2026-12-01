/** Opt-in isolated Cursor/Kiro validation server. Starting it never sends a prompt. */
import { Database } from 'bun:sqlite';
import { channel } from 'node:diagnostics_channel';
import { mkdirSync, writeFileSync } from 'node:fs';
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
const runtime = isolateServerRuntime();
const workspace = join(runtime.directory, 'workspace');
mkdirSync(workspace, { recursive: true });
writeFileSync(join(workspace, 'README.md'), 'Synthetic chat provenance validation workspace. No user repository or data.\n');
const outputDirectory = resolve(process.env.LILKA_NATIVE_TEST_OUTPUT_DIR ?? 'output/playwright/native-subagent-rerun');
mkdirSync(outputDirectory, { recursive: true });
const transportTrace: Array<Record<string, unknown>> = [];
const tracedRequests = new WeakMap<object, Record<string, unknown>>();
for (const event of ['create', 'headers', 'trailers', 'error'])
  channel(`undici:request:${event}`).subscribe((value: any) => {
    if (new URL(String(value.request?.origin ?? 'http://invalid.local')).origin !== 'https://openrouter.ai') return;
    let trace = tracedRequests.get(value.request);
    if (event === 'create') {
      trace = {
        id: crypto.randomUUID(),
        startedAt: Date.now(),
        method: value.request.method,
        path: value.request.path,
        contentLength: value.request.contentLength,
      };
      tracedRequests.set(value.request, trace!);
      transportTrace.push(trace!);
    }
    if (!trace) return;
    if (event === 'headers') {
      trace.headersElapsedMs = Date.now() - Number(trace.startedAt);
      trace.status = value.response?.statusCode;
    }
    if (event === 'trailers') trace.completedElapsedMs = Date.now() - Number(trace.startedAt);
    if (event === 'error')
      trace.error = { elapsedMs: Date.now() - Number(trace.startedAt), name: value.error?.name, code: value.error?.code, causeCode: value.error?.cause?.code };
    writeFileSync(join(outputDirectory, 'transport-trace.json'), JSON.stringify(transportTrace, null, 2));
  });

const databasePath = join(runtime.directory, 'validation.sqlite');
const { createChatE2EServer } = await import('../e2e/lilka/chat/setup');
const { DataSource } = await import('typeorm');
const { AiContract } = await import('@/server/lilka/messages/domain/contracts/ai.contract');
const { AgentContract } = await import('@/server/lilka/messages/domain/contracts/agent.contract');
const { SubagentDeliveryService } = await import('@/server/lilka/messages/domain/services/subagent-delivery.service');
const { AcpWarmSessionService } = await import('@/server/lilka/messages/domain/services/acp-warm-session.service');
const { ConversationGenerationRunService } = await import('@/server/lilka/messages/domain/services/conversation-generation-run.service');
const { ConversationTools } = await import('@/server/lilka/tools/outbound/tools/lilka/conversation.tools');
const { CreateAgentUseCase } = await import('@/server/lilka/agents/domain/use-cases/create-agent.use-case');
const { LinkAgentToProjectUseCase } = await import('@/server/lilka/projects/domain/use-cases/link-agent-to-project.use-case');
const { AgentType } = await import('@/server/shared/enums/agents/agent-type.enum');
const { AgentScopeType } = await import('@/server/shared/enums/agents/agent-scope-type.enum');
const { ToolCallPermissionKind } = await import('@/server/shared/enums/tools/tool-call-permission-kind.enum');
const nativeBaseUrl = process.env.LILKA_NATIVE_TEST_BASE_URL;
const nativeModelName = process.env.LILKA_NATIVE_TEST_MODEL;
if (!nativeBaseUrl || !nativeModelName)
  throw new Error('Set LILKA_NATIVE_TEST_BASE_URL and LILKA_NATIVE_TEST_MODEL to an explicitly configured compatible target');
const { app, baseUrl } = await createChatE2EServer({ realProvider: true, databasePath });
const db = app.get(DataSource);
const runs = app.get(ConversationGenerationRunService);
const providerErrors: Array<Record<string, unknown>> = [];
const actualAiPort = (app.get(AiContract) as any).aiPort;
const originalResolveModel = actualAiPort.getModelInstanceAsync.bind(actualAiPort);
const sanitizeProviderMessage = (value: unknown) =>
  String(value ?? '')
    .split(process.env.LILKA_NATIVE_TEST_API_KEY ?? 'never-a-real-key')
    .join('[REDACTED]');
actualAiPort.getModelInstanceAsync = async (config: any) => {
  const model = await originalResolveModel(config);
  return new Proxy(model, {
    get(target, property) {
      const original = Reflect.get(target, property, target);
      if (!['doGenerate', 'doStream'].includes(String(property)) || typeof original !== 'function') return original;
      return async (...args: any[]) => {
        try {
          return await original.apply(target, args);
        } catch (error: any) {
          let providerResponse: Record<string, unknown> | undefined;
          if (error?.responseBody) {
            try {
              const body = JSON.parse(error.responseBody);
              providerResponse = {
                message: sanitizeProviderMessage(body.error?.message),
                code: body.error?.code,
                provider: body.error?.metadata?.provider_name,
              };
            } catch {
              providerResponse = { body: 'Unparseable provider error response; raw body omitted' };
            }
          }
          const cause = error?.cause;
          const issues = (cause?.issues ?? cause?.cause?.issues ?? []).map((issue: any) => ({
            path: issue.path,
            message: sanitizeProviderMessage(issue.message),
            expected: issue.expected,
            received: issue.received,
          }));
          const value = cause?.value ?? cause?.data;
          const responseShape =
            value && typeof value === 'object'
              ? {
                  keys: Object.keys(value),
                  error: value.error ? { message: sanitizeProviderMessage(value.error.message), code: value.error.code } : undefined,
                  choices: Array.isArray(value.choices)
                    ? value.choices.map((choice: any) => ({
                        finishReason: choice.finish_reason,
                        messageKeys: Object.keys(choice.message ?? {}),
                        contentType: typeof choice.message?.content,
                        contentLength: typeof choice.message?.content === 'string' ? choice.message.content.length : undefined,
                        reasoningType: typeof choice.message?.reasoning,
                        toolCallCount: choice.message?.tool_calls?.length,
                      }))
                    : undefined,
                }
              : undefined;
          providerErrors.push({
            causeName: cause?.name,
            causeMessage: cause?.message ? sanitizeProviderMessage(cause.message) : undefined,
            issues,
            responseShape,
            observedAt: new Date().toISOString(),
            model: config.name,
            operation: String(property),
            errorName: error?.name,
            message: sanitizeProviderMessage(error?.message),
            statusCode: error?.statusCode,
            code: error?.code,
            causeCode: error?.cause?.code,
            providerResponse,
          });
          writeFileSync(join(outputDirectory, 'provider-errors.json'), JSON.stringify(providerErrors, null, 2));
          throw error;
        }
      };
    },
  });
};
writeFileSync(join(outputDirectory, 'provider-errors.json'), '[]');
const warmSessions = app.get(AcpWarmSessionService);
const deliveryService = app.get(SubagentDeliveryService);
const deliveryTimeline: Array<{ observedAt: string; event: string; receipt: unknown }> = [];
for (const method of ['accept', 'finish'] as const) {
  const actual = deliveryService[method].bind(deliveryService) as (...args: any[]) => Promise<unknown>;
  (deliveryService as any)[method] = async (...args: any[]) => {
    const receipt = await actual(...args);
    deliveryTimeline.push({ observedAt: new Date().toISOString(), event: method, receipt });
    writeFileSync(join(outputDirectory, 'delivery-timeline.json'), JSON.stringify(deliveryTimeline, null, 2));
    return receipt;
  };
}
// claimOperation now commits the incoming USER and both receipts atomically.
// Observe its returned receipt after commit rather than the internal transaction callback.
const actualClaimOperation = deliveryService.claimOperation.bind(deliveryService);
deliveryService.claimOperation = async (...args: Parameters<typeof actualClaimOperation>) => {
  const result = await actualClaimOperation(...args);
  if (result.receipt && (result.mode === 'execute' || result.mode === 'retry')) {
    deliveryTimeline.push({
      observedAt: new Date().toISOString(),
      event: result.mode === 'execute' ? 'accept' : 'retry',
      receipt: structuredClone(result.receipt),
    });
    writeFileSync(join(outputDirectory, 'delivery-timeline.json'), JSON.stringify(deliveryTimeline, null, 2));
  }
  return result;
};
const sessionIds = new Map<string, any>();
app.get(ConversationTools).registerAll();
const settings = (await db.getRepository('UserSettingsEntity').find())[0] as any;
// The full UI syncs a logged-out browser to null. Use the persistent local identity
// before owning any synthetic resources so opening the UI preserves the principal.
await db.getRepository('UserSettingsEntity').update(settings.id, { activeAccountId: null });
settings.activeAccountId = null;
const ownerId = settings.id;
const project = await db
  .getRepository('ProjectEntity')
  .save({ name: 'Real native persisted subagent validation', ownerId, localFolderPath: workspace, visibility: 'private' });
const tool = await db.getRepository('ToolEntity').save({
  name: 'list_recent_conversations',
  description: 'List synthetic conversations.',
  kind: 'builtin',
  source: 'lilka',
  parametersSchema: { type: 'object', properties: {} },
});
const { CreateProviderUseCase } = await import('@/server/lilka/providers/domain/use-cases/create-provider.use-case');
const { CreateModelUseCase } = await import('@/server/lilka/models/domain/use-cases/create-model.use-case');
const nativeProvider = await app.get(CreateProviderUseCase).execute({
  name: process.env.LILKA_NATIVE_TEST_PROVIDER ?? 'openai-compatible',
  baseUrl: nativeBaseUrl,
  apiKey: process.env.LILKA_NATIVE_TEST_API_KEY ?? 'local-test',
});
const concreteModel = await app
  .get(CreateModelUseCase)
  .execute({ name: nativeModelName, providerId: nativeProvider.id, supportsTools: true, supportsStreaming: true });
const { CustomModelService } = await import('@/server/lilka/models/domain/services/custom-model.service');
const nativeModel = await app.get(CustomModelService).save({
  name: 'Revisão com limite de saída',
  routerConfig: {
    version: 1,
    candidates: [{ type: 'model', id: concreteModel.id }],
    decisionModel: { type: 'model', id: concreteModel.id },
    mode: 'select',
    timeoutMs: Number(process.env.LILKA_NATIVE_TEST_TIMEOUT_MS ?? 60000),
    decisionTimeoutMs: Number(process.env.LILKA_NATIVE_TEST_TIMEOUT_MS ?? 30000),
    maxOutputTokens: 2048,
    criteria: 'Select the only candidate. Preserve its real text and tool calls exactly; never synthesize or invent outputs.',
  },
});
async function nativeAgent(name: string, toolCallPermissions: any[] = []) {
  const agent = await app.get(CreateAgentUseCase).execute({
    name,
    type: AgentType.INTERNAL,
    scopeType: AgentScopeType.PROJECT,
    scopeProjectId: project.id,
    modelId: nativeModel.id,
    executionSequence: [{ type: 'model', id: nativeModel.id }],
    systemPrompt:
      'Follow the latest user request exactly. Use authorized coordination tools when provided. When a marker is requested without coordination, return exactly that marker and no extra words.',
    toolCallPermissions,
    generativeUiEnabled: false,
    injectKnowledgeContext: false,
    injectProjectMemory: false,
  });
  await app.get(LinkAgentToProjectUseCase).execute({ projectId: project.id, agentId: agent.id });
  return agent;
}
const singleAgent = await nativeAgent('Revisor de contratos');
const workers = await Promise.all(['Analista de contratos', 'Revisor de testes'].map((name) => nativeAgent(name)));
const leader = await nativeAgent(
  'Coordenador da revisão',
  workers.map((worker) => ({ kind: ToolCallPermissionKind.ADVISOR, advisorAgentId: worker.id })),
);
const nativeAgents = [singleAgent, leader, ...workers];
const providers: Record<string, any> = {};
for (const config of configs) {
  const provider = await db.getRepository('AcpProviderEntity').save({
    name: `Real ${config.name}`,
    command: config.command,
    args: config.args?.split(',') ?? [],
    envData: config.envData ? JSON.parse(config.envData) : undefined,
  });
  const agent = await app.get(CreateAgentUseCase).execute({
    name: `Real ${config.name} native validation`,
    type: AgentType.ACP,
    scopeType: AgentScopeType.PROJECT,
    scopeProjectId: project.id,
    acpProviderId: provider.id,
    executionSequence: [{ type: 'acp', id: provider.id }],
    systemPrompt:
      'Validate only the authorized synthetic Lilka flow. Use only Lilka workspace MCP discovery and delegation tools. Never use terminal, files, external services, CLI-native agents, send_message_to_conversation, or create chats manually. Follow actual returned IDs. Do not retry a failed spawn or substitute another tool. Report failure honestly.',
    toolCallPermissions: [
      { kind: ToolCallPermissionKind.TOOL, toolId: tool.id },
      ...nativeAgents.map((worker) => ({ kind: ToolCallPermissionKind.ADVISOR, advisorAgentId: worker.id })),
    ],
  });
  await app.get(LinkAgentToProjectUseCase).execute({ projectId: project.id, agentId: agent.id });
  const roots: Record<string, string> = {};
  for (const scenario of ['single', 'team']) {
    const root = await db.getRepository('ConversationEntity').save({
      title: `${config.name} ${scenario} Root`,
      kind: 'agent',
      surface: 'chat',
      targetId: agent.id,
      targetName: agent.name,
      projectId: project.id,
      parentHistoryAccess: false,
    });
    roots[scenario] = root.id;
  }
  providers[config.name.toLowerCase()] = { agentId: agent.id, roots };
}
const started: Array<{ provider: string; scenario: string; marker: string; runId: string; invocationId: string }> = [];
const evidence = async () => {
  const conversations = await db.getRepository('ConversationEntity').find({ where: { projectId: project.id } });
  const messages = await db.getRepository('MessageEntity').find({ where: conversations.map((c) => ({ conversationId: c.id })), order: { createdAt: 'ASC' } });
  const runRecords = await db.getRepository('ConversationGenerationRunEntity').find({ order: { startedAt: 'ASC' } });
  const receipts = await db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='acp_delegation_invocation'");
  const delegations = receipts.length ? await db.query('SELECT id,state,targets,result FROM acp_delegation_invocation WHERE projectId=?', [project.id]) : [];
  const tables = new Set((await db.query("SELECT name FROM sqlite_master WHERE type='table'")).map((row: any) => row.name));
  const teamPlans = tables.has('acp_subagent_team_plan') ? await db.query('SELECT leaderConversationId,plan FROM acp_subagent_team_plan') : [];
  const deliveryTables = [...tables].filter((name: any) => /subagent.*delivery|delivery.*receipt/i.test(name));
  const deliveries: Record<string, any[]> = {};
  for (const name of deliveryTables) {
    if (!/^[a-z_]+$/.test(String(name))) throw new Error('Unexpected delivery table name');
    deliveries[String(name)] = await db.query(`SELECT * FROM ${name}`);
  }
  const sessions = Object.fromEntries([...sessionIds.entries()].map(([key, id]) => [key, warmSessions.getSnapshot(id)]));
  const value = {
    started,
    runs: runRecords,
    messages,
    conversations,
    delegations,
    teamPlans,
    deliveries,
    sessions,
    deliveryTimeline,
    providerErrors,
    transportTrace,
  };
  writeFileSync(join(outputDirectory, 'evidence.json'), JSON.stringify(value, null, 2));
  return value;
};
function buildPrompt(provider: string, scenario: string, marker: string, invocationId: string) {
  const prohibited =
    'Use only actual returned IDs. Never invent IDs, create chats manually, use send_message_to_conversation, terminal, files, or CLI-native agents. Do not retry a failed or ambiguous tool call. For received/processing delivery call inspect_subagent_delivery with the actual subagentId and receiptId to read its state; repeat only that read-only inspection while processing, never resend. Treat receipt deliveryStatus received separately from executionStatus completed or failed; never assume success from text. Report actual received/completed/failed status and identifiers.';
  if (scenario === 'single') {
    const args = { targetAgentId: singleAgent.id, name: singleAgent.name, invocationId, prompt: `Return exactly ${marker}SPAWN1` };
    return `Authorized isolated validation. Discover the actual Lilka spawn_subagent, message_subagent and inspect_subagent_delivery tools if necessary. Call Lilka spawn_subagent exactly once with ${JSON.stringify(args)}. Read the actual result and persisted child subagentId. If spawn returns received/processing, inspect_subagent_delivery until completed or failed without resending. Only after confirmed completed spawn call message_subagent exactly once to this returned child with message "Return exactly ${marker}FOLLOW1". ${prohibited} Finish with actual child IDs, receipts and observed responses.`;
  }
  const tasks = workers.map((worker, index) => ({ targetAgentId: worker.id, name: worker.name, prompt: `Return exactly ${marker}SPAWN${index + 1}` }));
  const objective = `Coordinate this review through the provided native tools. Spawn exactly the two planned workers by calling spawn_subagent with taskIndex 0 and 1, once per index. Read their actual replies and submit_result with a concise synthesis including both returned SPAWN markers and marker ${marker}LEADERSPAWN. Do not fabricate worker answers.`;
  const args = { invocationId, leaderTargetAgentId: leader.id, leaderName: leader.name, objective, tasks };
  const followup = `Continue the existing review. Use message_subagent exactly once per existing worker child: send "Return exactly ${marker}FOLLOW1" to Analista de contratos and "Return exactly ${marker}FOLLOW2" to Revisor de testes. Use their existing actual child UUIDs; do not spawn new workers. Inspect actual results and submit_result with a concise synthesis including both returned FOLLOW markers and marker ${marker}LEADERFOLLOW. Do not fabricate responses.`;
  return `Authorized isolated validation. Discover the ACTUAL Lilka spawn_subagent_team, message_subagent and inspect_subagent_delivery tools if needed. Call Lilka spawn_subagent_team exactly once with ${JSON.stringify(args)}. Its tree must contain one persisted leader child and two worker grandchildren. Read the actual result. If the spawn acknowledgement says received/processing, inspect_subagent_delivery with its actual leader subagentId and receiptId until executionStatus completed or failed; do not retry spawn. Only after confirmed completed leader spawn, call message_subagent exactly once to the returned leaderSubagentId (or top-level subagentId), with message ${JSON.stringify(followup)}. Parent messages ONLY its direct leader child; the real leader must use message_subagent on its own workers and synthesize their responses. ${prohibited} Finish with actual tree IDs, delivery receipts, worker replies and leader synthesis.`;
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
          Object.entries(providers).flatMap(([provider, config]) =>
            ['single', 'team'].map((scenario) => ({
              provider,
              scenario,
              sourceId: config.roots[scenario],
              nativeChildAgentIds: nativeAgents.map((worker) => worker.id),
              prompt: buildPrompt(provider, scenario, `NATIVE${provider.toUpperCase()}${scenario.toUpperCase()}`, crypto.randomUUID()),
            })),
          ),
        );
      if (request.method === 'POST' && url.pathname === '/__validation/probe-sse') {
        if (started.length) return Response.json({ error: 'Probe must happen before any parent runs' }, { status: 409 });
        const { streamText } = await import('ai');
        const model = await actualAiPort.getModelInstanceAsync({
          id: concreteModel.id,
          name: concreteModel.name,
          provider: { name: nativeProvider.name, baseUrl: nativeBaseUrl, apiKey: process.env.LILKA_NATIVE_TEST_API_KEY ?? '', authFields: [] },
        });
        const response = streamText({ model, prompt: 'Return exactly REMOTESSE42', maxOutputTokens: 32, maxRetries: 0 });
        let text = '';
        let chunks = 0;
        for await (const chunk of response.textStream) {
          text += chunk;
          chunks += 1;
        }
        const providerResponse = await response.response;
        const result = {
          realRemoteSSE: true,
          concreteModel: concreteModel.name,
          maxOutputTokens: 32,
          text,
          chunks,
          exact: text === 'REMOTESSE42',
          finishReason: await response.finishReason,
          responseId: providerResponse.id,
          modelId: providerResponse.modelId,
          usage: await response.usage,
          providerMetadata: await response.providerMetadata,
        };
        writeFileSync(join(outputDirectory, 'remote-sse-probe.json'), JSON.stringify(result, null, 2));
        return Response.json(result);
      }
      if (request.method === 'POST' && url.pathname === '/__validation/probe') {
        if (started.length) return Response.json({ error: 'Probe must happen before any parent runs' }, { status: 409 });
        const agent = await app.get(AgentContract).queryAgentById(singleAgent.id);
        const stream = app.get(AiContract).generateStream({
          agent,
          model: agent.model!,
          userSettings: settings,
          history: [],
          parsedPrompt: [{ type: 'text', text: 'Return exactly APPBOUNDEDREADY42' }],
          projectId: project.id,
          userProfileId: ownerId,
          agentId: agent.id,
        });
        let next = await stream.next();
        while (!next.done) next = await stream.next();
        const result = {
          actualAppAdapter: true,
          targetRouterModel: nativeModel.name,
          concreteModel: concreteModel.name,
          configuredMaxOutputTokens: 2048,
          result: next.value,
          exact: next.value.text === 'APPBOUNDEDREADY42',
        };
        writeFileSync(join(outputDirectory, 'app-pipeline-probe.json'), JSON.stringify(result, null, 2));
        return Response.json(result);
      }
      if (request.method === 'POST' && url.pathname === '/__validation/warm') {
        const { provider, scenario } = (await request.json()) as { provider: string; scenario: string };
        const config = providers[provider.toLowerCase()];
        if (!config || !['single', 'team'].includes(scenario)) return Response.json({ error: 'Unknown validation root' }, { status: 400 });
        const snapshot = await warmSessions.ensure({
          projectId: project.id,
          conversationId: config.roots[scenario],
          agentId: config.agentId,
          workspaceCwd: workspace,
        });
        sessionIds.set(`${provider}/${scenario}`, snapshot.warmSessionId);
        await evidence();
        return Response.json(snapshot);
      }
      if (request.method === 'POST' && url.pathname === '/__validation/start') {
        const { provider, scenario } = (await request.json()) as { provider: string; scenario: string };
        const config = providers[provider.toLowerCase()];
        if (!config || !['single', 'team'].includes(scenario))
          return Response.json({ error: 'Use scenario matching the selected validation mode' }, { status: 400 });
        if (started.some((item) => item.provider === provider && item.scenario === scenario))
          return Response.json({ error: 'Provider was already started; inspect status' }, { status: 409 });
        const marker = `${provider.toLowerCase() === 'cursor' ? 'C' : 'K'}${scenario === 'single' ? 'S' : 'T'}${Date.now() % 1000000}`;
        const invocationId = crypto.randomUUID();
        const prompt = buildPrompt(provider, scenario, marker, invocationId);
        const run = await runs.start({
          conversationId: config.roots[scenario],
          agentId: config.agentId,
          projectId: project.id,
          accountUserId: ownerId,
          userPrompt: prompt,
          lifecycleTrigger: 'manual',
        });
        started.push({ provider, scenario, marker, runId: run.runId, invocationId });
        await evidence();
        return Response.json({
          runId: run.runId,
          marker,
          sourceConversationId: config.roots[scenario],
          nativeChildAgentIds: nativeAgents.map((worker) => worker.id),
          invocationId,
        });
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
    port: Number(process.env.LILKA_REAL_ACP_UI_PORT ?? 5186),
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
  uiUrl: `http://127.0.0.1:${process.env.LILKA_REAL_ACP_UI_PORT ?? 5186}`,
  outputDirectory,
  realProvider: true,
  promptsStarted: 0,
  validationMode: 'real-native-leader-teams',
  singleAgentId: singleAgent.id,
  leaderAgentId: leader.id,
  workerAgentIds: workers.map((worker) => worker.id),
  nativeModel: { name: concreteModel.name, provider: nativeProvider.name },
  targetRouter: {
    modelId: nativeModel.id,
    name: nativeModel.name,
    provider: 'custom-models',
    maxOutputTokens: 2048,
    timeoutMs: Number(process.env.LILKA_NATIVE_TEST_TIMEOUT_MS ?? 60000),
    candidates: [concreteModel.id],
  },
  nativeChildAgentIds: nativeAgents.map((worker) => worker.id),
};
writeFileSync(join(outputDirectory, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify(manifest));

// Local integration fixtures can reuse the exact configured application without another provider/account.
export const nativeValidationRuntime = { app, db, runs, workspace, outputDirectory, project, providers, singleAgent, ownerId, evidence, manifest };
