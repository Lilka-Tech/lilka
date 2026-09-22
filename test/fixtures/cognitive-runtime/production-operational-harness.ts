import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { DecisionModelEntity } from '@/server/lilka/cognitive-runtime/domain/entities/decision-model.entity';
import { KnowledgeChunkEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-chunk.entity';
import { KnowledgeLabEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-lab.entity';
import { KnowledgeSourceEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-source.entity';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { McpSecurityPolicyService } from '@/server/lilka/mcps/domain/services/mcp-security-policy.service';
import { ConnectMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/connect-mcp.use-case';
import { ConversationGenerationRunEntity } from '@/server/lilka/messages/domain/entities/conversation-generation-run.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { MessageRouter } from '@/server/lilka/messages/inbound/routers/message.router';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { KnowledgeLabTools } from '@/server/lilka/tools/outbound/tools/lilka/knowledge-lab.tools';
import { DirToolsProvider } from '@/server/lilka/tools/outbound/tools/system/filesystem/dir.tools';
import { GitCoreToolsProvider } from '@/server/lilka/tools/outbound/tools/system/git/git-core.tools';
import { WorkspaceToolsModule } from '@/server/lilka/tools/workspace-tools.module';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { KnowledgeChunkType } from '@/server/shared/enums/knowledge-labs/knowledge-chunk-type.enum';
import { KnowledgeSourceStatus } from '@/server/shared/enums/knowledge-labs/knowledge-source-status.enum';
import { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';
import type { UUID } from '@/server/shared/types/uuid';
import { createPersistedRuntimeHarness } from './persisted-runtime-harness';

export const operationalPrompts = [
  'Leia meus tickets abertos no Jira.',
  'Encontre a pasta regression-target dentro do projeto.',
  'Mostre os arquivos alterados no Git sem modificar o repositório.',
  'Como executar e testar Laya?',
];

/** Production Nest/SQLite/registry/MCP stack. Only inference is deterministic by default. */
export async function createProductionOperationalHarness(
  options: { layaEndpoint?: string; mcpRead?: () => Promise<Record<string, unknown>>; additionalTools?: ToolDefinition[] } = {},
) {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = Bun.fetch;
  const previousPrivate = process.env.LILKA_MCP_ALLOW_PRIVATE_NETWORKS;
  process.env.LILKA_MCP_ALLOW_PRIVATE_NETWORKS = 'true';
  const base = await createPersistedRuntimeHarness({
    nativeTools: true,
    extraModules: [WorkspaceToolsModule],
  });
  const { app, db, projectId } = base;
  const project = await db.query('SELECT localFolderPath FROM project_entity WHERE id = ?', [projectId]);
  const root = project[0].localFolderPath as string;
  await mkdir(join(root, 'nested', 'regression-target'), { recursive: true });
  await mkdir(join(root, 'nested', 'irrelevant'), { recursive: true });
  await symlink('/tmp', join(root, 'outside-link'));
  await writeFile(join(root, 'tracked.txt'), 'initial\n');
  await git(root, ['init', '-q']);
  await git(root, ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@localhost', 'add', '.']);
  await git(root, ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@localhost', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture']);
  await writeFile(join(root, 'tracked.txt'), 'changed\n');

  const mcpCalls: Array<{ tool: string; args: unknown }> = [];
  const mcpServer = new McpServer({
    name: 'Authorized read-only Jira',
    version: '1',
  });
  mcpServer.registerTool(
    'opaque_reader',
    {
      description: 'Opaque read-only tool with unknown generation dependencies',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => ({
      content: [{ type: 'text', text: 'must not execute in closed scope' }],
    }),
  );
  mcpServer.registerTool(
    'read_identity',
    {
      description: 'Read current authenticated Jira account identity before querying personal tickets',
      inputSchema: {},
      annotations: { readOnlyHint: true },
      _meta: { 'lilka/generative': false },
    },
    async () => {
      mcpCalls.push({ tool: 'read_identity', args: {} });
      const result = { accountName: 'current-user' };
      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        structuredContent: result,
      };
    },
  );
  mcpServer.registerTool(
    'read_tickets',
    {
      description: 'Read open Jira tickets for the authenticated accountName obtained from read_identity',
      inputSchema: { accountName: z.string() },
      annotations: { readOnlyHint: true },
      _meta: { 'lilka/generative': false },
    },
    async (args) => {
      mcpCalls.push({ tool: 'read_tickets', args });
      const result = options.mcpRead
        ? await options.mcpRead()
        : {
            issues: [
              {
                key: 'LILKA-101',
                summary: 'Validate System 1',
                assignee: args.accountName,
              },
              {
                key: 'LILKA-102',
                summary: 'Inspect closed runtime',
                assignee: args.accountName,
              },
            ],
          };
      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        structuredContent: {
          ...result,
          _meta: {
            'lilka/presentation': {
              path: 'issues',
              presentation: {
                kind: 'table',
                columns: [
                  { key: 'key', label: 'Ticket' },
                  { key: 'summary', label: 'Summary' },
                ],
              },
            },
          },
        },
      };
    },
  );
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: () => crypto.randomUUID(),
    enableJsonResponse: true,
  });
  await mcpServer.connect(transport);
  const server = Bun.serve({
    port: 0,
    idleTimeout: 60,
    fetch: (request) => transport.handleRequest(request),
  });
  const mcp = await db.getRepository(McpEntity).save({
    name: 'acceptance_jira',
    transport: McpTransport.STREAMABLE_HTTP,
    url: `${server.url}mcp`,
  });
  // Isolated HTTP fixture transport exception, restricted to this exact ephemeral URL.
  // Authorization, live tool contract, discovery, execution and generation guards remain production services.
  const security = app.get(McpSecurityPolicyService);
  const validate = security.validateConfigWithResolvedHost.bind(security);
  security.validateConfigWithResolvedHost = async (config) => (config.url === mcp.url ? config : validate(config));
  const connected = await app.get(ConnectMcpUseCase).execute(mcp.id);

  const registry = app.get(ToolRegistryContract);
  const folder = app.get(DirToolsProvider).build().find_project_folders!;
  const status = app.get(GitCoreToolsProvider).build().git_status!;
  registry.register(folder.name, folder);
  registry.register(status.name, status);
  app.get(KnowledgeLabTools).registerAll();
  for (const definition of options.additionalTools ?? []) registry.register(definition.name, definition);
  const definitions = [folder, status, registry.get('search_project_knowledge')!, ...(options.additionalTools ?? [])];
  const tools = await db.getRepository(ToolEntity).save(
    definitions.map((definition) => ({
      name: definition.name,
      description: definition.description,
      source: 'internal',
      parametersSchema: definition.parametersSchema,
    })),
  );
  await db.getRepository(DecisionModelEntity).update(base.decision.id, {
    backendKind: DecisionBackendKind.LAYA,
    config: {
      backend: 'laya',
      endpoint: options.layaEndpoint ?? `${base.stub.url}/v1/systemone`,
    },
  });
  const policy = CognitivePolicySchema.parse({
    version: 1,
    controller: 'closed',
    toolFilter: {
      allowed: [
        ...definitions.map((item) => item.name),
        ...(connected.tools ?? []).filter((item) => item.sourceName !== 'opaque_reader').map((item) => item.name),
      ],
    },
    routes: {
      loop: {
        engines: [{ kind: 'decision', id: base.decision.id }],
        timeoutMs: 60_000,
        minConfidence: 0,
      },
    },
  });
  const agent = await db.getRepository(AgentEntity).save({
    name: 'Laya production acceptance',
    type: AgentType.LLM,
    scopeType: AgentScopeType.PROJECT,
    scopeProjectId: projectId,
    cognitivePolicy: policy,
    executionStrategy: ExecutionStrategy.SYSTEM_1_ONLY,
    decisionModelId: base.decision.id,
  });
  await db.getRepository(ToolCallPermissionEntity).save([
    ...tools.map((tool) => ({
      agentId: agent.id,
      kind: ToolCallPermissionKind.TOOL,
      toolId: tool.id as UUID,
    })),
    { agentId: agent.id, kind: ToolCallPermissionKind.MCP, mcpId: mcp.id },
  ]);
  const lab = await db.getRepository(KnowledgeLabEntity).save({ name: 'Project reference', projectId });
  const source = await db.getRepository(KnowledgeSourceEntity).save({
    name: 'Project handbook',
    labId: lab.id,
    sourceType: KnowledgeSourceType.TEXT,
    status: KnowledgeSourceStatus.READY,
    publishedVersionId: crypto.randomUUID() as UUID,
  });
  await db.getRepository(KnowledgeChunkEntity).save(
    [
      {
        content: 'Laya: start the external runtime on port 1235 and register the custom provider.',
        position: 0,
      },
      {
        content: 'Laya: validate choice, score and noul before running operational conversations.',
        position: 1,
      },
      {
        content: 'Bananas oranges apples fruit basket unrelated.',
        position: 2,
      },
    ].map((chunk) => ({
      ...chunk,
      sourceId: source.id,
      sourceVersionId: source.publishedVersionId,
      labId: lab.id,
      chunkType: KnowledgeChunkType.TEXT,
    })),
  );

  base.stub.options.completeDistribution = true;
  base.stub.options.probabilityTrue = (request) => {
    const results = JSON.stringify((request.state as unknown as { observations?: unknown[] }).observations ?? []);
    return /jira/i.test(request.state.goal) && !results.includes('issues') ? 0 : 1;
  };
  base.stub.options.choose = chooseOperationalAnswer;
  const requests: string[] = [];
  const generativeCalls: string[] = [];
  const processes: Array<{ command: string; args: string[] }> = [];
  const aiPort = app.get(AiPort);
  const getModel = aiPort.getModelInstanceAsync.bind(aiPort);
  aiPort.getModelInstanceAsync = async (config) => {
    generativeCalls.push(config.name);
    return getModel(config);
  };
  const execFile = ExecHelper.execFile;
  ExecHelper.execFile = (command, args = [], options) => {
    processes.push({ command, args });
    return execFile(command, args, options);
  };
  const actualFetch = globalThis.fetch;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(input instanceof Request ? input.url : String(input));
    return actualFetch(input, init);
  }) as typeof fetch;
  const service = app.get(ConversationGenerationRunService);
  return {
    ...base,
    root,
    agent,
    policy,
    mcpCalls,
    requests,
    allowedRequestUrls: [mcp.url!, options.layaEndpoint ?? `${base.stub.url}/v1/systemone`],
    source,
    generativeCalls,
    processes,
    mcp,
    async run(userPrompt: string) {
      const before = await git(root, ['status', '--porcelain=v1']);
      const started = await app.get(MessageRouter).startConversationGeneration({
        agentId: agent.id,
        projectId,
        userPrompt,
      } as never);
      let run: Awaited<ReturnType<ConversationGenerationRunService['queryRunById']>>;
      for (let i = 0; i < 3000; i++) {
        run = await service.queryRunById(started.runId);
        if (run && !['pending', 'running'].includes(run.status)) break;
        await Bun.sleep(20);
      }
      const persisted = await db.getRepository(ConversationGenerationRunEntity).findOneByOrFail({ id: started.runId });
      const messages = await db.getRepository(MessageEntity).findBy({ conversationId: persisted.conversationId! });
      const assistant = messages.find((message) => message.role === MessageRole.ASSISTANT);
      return {
        run,
        persisted,
        messages,
        assistant,
        gitBefore: before,
        gitAfter: await git(root, ['status', '--porcelain=v1']),
      };
    },
    async close() {
      ExecHelper.execFile = execFile;
      aiPort.getModelInstanceAsync = getModel;
      globalThis.fetch = actualFetch;
      await base.close();
      await mcpServer.close();
      server.stop(true);
      globalThis.fetch = previousFetch;
      if (previousPrivate === undefined) delete process.env.LILKA_MCP_ALLOW_PRIVATE_NETWORKS;
      else process.env.LILKA_MCP_ALLOW_PRIVATE_NETWORKS = previousPrivate;
    },
  };
}

function chooseOperationalAnswer(_id: string, question: { criteria: Record<string, string> }, request: { state: Record<string, any> }): string | undefined {
  const ids = Object.keys(question.criteria);
  const observations = JSON.stringify(request.state.observations ?? request.state.artifacts ?? []);
  const find = (pattern: RegExp) => ids.find((id) => pattern.test(question.criteria[id]!));
  if (_id === 'resolve_context') return find(/authenticated.*identity/i) ?? ids.find((id) => question.criteria[id]?.includes('Ask the user'));
  if (/jira/i.test(request.state.goal)) return jiraAnswer(observations, find);
  if (ids.includes('DONE')) return 'DONE';
  const pattern = /pasta/i.test(request.state.goal)
    ? /Find directories/
    : /git/i.test(request.state.goal)
      ? /git repository status/
      : /Read relevant indexed guidance/;
  return find(pattern);
}

function jiraAnswer(observations: string, find: (pattern: RegExp) => string | undefined): string | undefined {
  if (observations.includes('LILKA-') || observations.includes('issues')) return 'DONE';
  return find(observations.includes('accountName') ? /Read open Jira tickets/ : /Read current authenticated Jira/);
}

async function git(cwd: string, args: string[]) {
  const child = Bun.spawn(['git', '-C', cwd, ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (exit) throw new Error(stderr);
  return stdout;
}
