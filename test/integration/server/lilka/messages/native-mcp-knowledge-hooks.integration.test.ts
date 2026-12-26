import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { MockLanguageModelV3 } from 'ai/test';
import { DataSource } from 'typeorm';
import { CreateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/create-conversation.use-case';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { KnowledgeChunkRepository } from '@/server/lilka/knowledge-labs/domain/repositories/knowledge-chunk.repository';
import { KnowledgeRetrievalService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { createLilkaAppHarness } from '../../../../harnesses/lilka-server.harness';

it('runs native SDK callbacks through real MCP to scoped Knowledge and a failing then repaired error Hook', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-native-mcp-chain-'));
  const previous = { data: process.env.LILKA_DATA_DIR, allowlist: process.env.LILKA_MCP_STDIO_ALLOWLIST };
  process.env.LILKA_DATA_DIR = directory;
  process.env.LILKA_MCP_STDIO_ALLOWLIST = 'bun';
  let harness: Awaited<ReturnType<typeof createLilkaAppHarness>> | undefined;
  let app: Awaited<ReturnType<typeof createLilkaAppHarness>>['app'] | undefined;
  const requests: unknown[] = [];
  let runtimeName = '',
    currentCall = '',
    turn = 0,
    mcpShouldFail = true,
    hookShouldFail = true,
    hookCalls = 0,
    callbackCalls = 0;
  const usage = { inputTokens: { total: 12, noCache: 12, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };
  const model = new MockLanguageModelV3({
    doStream: async (request) => {
      requests.push(request);
      const tool = turn++ === 0;
      return {
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            if (tool)
              controller.enqueue({
                type: 'tool-call',
                toolCallId: currentCall,
                toolName: 'execute_tools',
                input: JSON.stringify({ name: runtimeName, args: { query: 'orquidea', fail: mcpShouldFail } }),
              });
            else {
              controller.enqueue({ type: 'text-start', id: 'answer' });
              controller.enqueue({ type: 'text-delta', id: 'answer', delta: 'NATIVE_CHAIN_FINISHED' });
              controller.enqueue({ type: 'text-end', id: 'answer' });
            }
            controller.enqueue({ type: 'finish', finishReason: { unified: tool ? 'tool-calls' : 'stop', raw: tool ? 'tool-calls' : 'stop' }, usage });
            controller.close();
          },
        }),
      };
    },
  });
  const http = createServer();
  try {
    const fixture = await createLilkaAppHarness({
      skipSeeds: true,
      dataDir: directory,
      databasePath: join(directory, 'runtime.sqlite'),
      nativeModel: model,
    });
    harness = fixture;
    app = fixture.app;
    const db = fixture.dataSource;
    const mutate = async (name: string, input: unknown) => {
      const response = await fetch(`${fixture.baseUrl}/trpc/${name}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(JSON.stringify(body));
      return body.result.data;
    };
    const { model: seededModel } = await fixture.seedProviderAndModel({ provider: { name: 'Native chain provider' } });
    const seededAgent = await fixture.seedAgent({ name: 'Native chain', modelId: seededModel.id });
    const agentId = seededAgent.id;
    const project = await mutate('projectRouter.createProject', { name: 'Native MCP Knowledge scope', localFolderPath: directory });
    await mutate('projectRouter.linkAgent', { projectId: project.id, agentId });
    await db.getRepository('AgentEntity').update(agentId, { injectKnowledgeContext: true });
    const lab = await db.getRepository('KnowledgeLabEntity').save({ projectId: project.id, name: 'Bound QA Knowledge', status: 'active' });
    const source = await db
      .getRepository('KnowledgeSourceEntity')
      .save({ labId: lab.id, sourceType: 'text', name: 'Synthetic manual', content: 'orquidea KNOWLEDGE_CHAIN_MARKER', status: 'ready' });
    const version = await db
      .getRepository('KnowledgeSourceVersionEntity')
      .save({ sourceId: source.id, status: 'ready', contentHash: 'a'.repeat(64), parser: 'text', parserVersion: 'fixture', extractedContent: source.content });
    await db.getRepository('KnowledgeSourceEntity').update(source.id, { publishedVersionId: version.id });
    const [chunk] = await app
      .get(KnowledgeChunkRepository)
      .replaceSourceChunks(source.id, [
        { sourceId: source.id, labId: lab.id, sourceVersionId: version.id, chunkType: 'text', content: source.content, position: 0, entities: [] },
      ]);
    await db.getRepository('AgentKnowledgeLabBindingEntity').save({ agentId, labId: lab.id });
    const retrieval = app.get(KnowledgeRetrievalService);
    expect((await retrieval.retrieveForAgent({ agentId, projectId: project.id, query: 'orquidea' })).citations.map((c) => c.chunkId)).toContain(chunk.id);
    expect((await retrieval.retrieveForAgent({ agentId: randomUUID(), projectId: project.id, query: 'orquidea' })).citations).toHaveLength(0);
    expect((await retrieval.retrieveForAgent({ agentId, projectId: randomUUID(), query: 'orquidea' })).citations).toHaveLength(0);
    http.on('request', async (request, response) => {
      const query = new URL(request.url!, 'http://localhost').searchParams.get('query') ?? '';
      callbackCalls++;
      const result = await retrieval.retrieveForAgent({ agentId, projectId: project.id, query });
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ marker: 'MCP_CALLBACK_REAL', citations: result.citations }));
    });
    await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
    const address = http.address() as { port: number };
    const mcp = await mutate('mcpRouter.createMcp', {
      name: 'phase3_knowledge',
      transport: 'stdio',
      command: 'bun',
      args: [join(process.cwd(), 'test/fixtures/phase3-knowledge-mcp.ts')],
      envData: { MCP_QA_CALLBACK_URL: `http://127.0.0.1:${address.port}` },
    });
    const connected = await mutate('mcpRouter.connectMcp', { id: mcp.id });
    runtimeName = connected.tools[0].name;
    await db.getRepository('ToolCallPermissionEntity').save({ agentId, kind: 'mcp', mcpId: mcp.id });
    const hookTool = await db.getRepository('ToolEntity').save({
      name: 'phase3_error_hook',
      description: 'Synthetic hook outcome',
      source: 'fixture',
      parametersSchema: { type: 'object', properties: {} },
      kind: 'builtin',
      projectId: project.id,
    });
    await db.getRepository('ToolCallPermissionEntity').save({ agentId, kind: 'tool', toolId: hookTool.id });
    app.get(ToolRegistryContract).register(hookTool.name, {
      name: hookTool.name,
      description: hookTool.description,
      parametersSchema: hookTool.parametersSchema,
      execute: async () => {
        hookCalls++;
        if (hookShouldFail) throw new Error('QA_HOOK_FAILURE');
        return { success: true, marker: 'QA_HOOK_REPAIRED' };
      },
    });
    const actionId = randomUUID();
    await new HookConfigurationRepository(db).createDefinition(
      { ownerType: 'project', ownerId: project.id, event: 'tool_calling_error', resolution: 'compose', enabled: true, order: 0, revision: 1 },
      [
        {
          id: actionId,
          kind: 'tool',
          enabled: true,
          order: 0,
          revision: 1,
          condition: null,
          config: { id: actionId, kind: 'tool', enabled: true, order: 0, condition: null, tool: { type: 'tool', id: hookTool.id }, inputTemplate: '{}' },
          failurePolicy: { kind: 'stop' },
        },
      ],
    );
    const run = async (label: string) => {
      turn = 0;
      currentCall = `mcp-${label}`;
      const conversation = await app!
        .get(CreateConversationUseCase)
        .execute({ title: `Native ${label}`, kind: ConversationKind.AGENT, targetId: agentId, projectId: project.id });
      const chunks: unknown[] = [];
      let failure: unknown;
      try {
        for await (const event of app!.get(GenerateConversationStreamUseCase).execute({
          conversationId: conversation.id,
          agentId,
          projectId: project.id,
          userPrompt: 'orquidea use MCP lookup',
          generationRunId: randomUUID() as never,
        }))
          chunks.push(event);
      } catch (error) {
        failure = error;
      }
      return { conversation, chunks, failure };
    };
    const failed = await run('failed-hook');
    expect(callbackCalls).toBe(1);
    expect(hookCalls).toBe(1);
    const firstEvents = await db.query("SELECT type,payload FROM trace_event_entity WHERE type LIKE 'hook.%' OR type LIKE 'tool.call.%'");
    expect(firstEvents.some((event: any) => event.type === 'hook.action.failed')).toBe(true);
    hookShouldFail = false;
    const repaired = await run('repaired-hook');
    expect(callbackCalls).toBe(2);
    expect(hookCalls).toBe(2);
    const events = await db.query("SELECT type,payload FROM trace_event_entity WHERE type LIKE 'hook.%' OR type LIKE 'tool.call.%'");
    expect(events.some((event: any) => event.type === 'hook.action.completed')).toBe(true);
    expect(events.some((event: any) => event.type === 'tool.call.failed')).toBe(true);
    mcpShouldFail = false;
    const success = await run('success');
    expect(callbackCalls).toBe(3);
    expect(hookCalls).toBe(2);
    expect(JSON.stringify(success.chunks)).toContain('NATIVE_CHAIN_FINISHED');
    expect(success.failure).toBeUndefined();
    expect(JSON.stringify(requests)).toContain('MCP_CALLBACK_REAL');
    expect(JSON.stringify(requests)).toContain('KNOWLEDGE_CHAIN_MARKER');
    expect(JSON.stringify(requests)).toContain(chunk.id);
    expect(JSON.stringify({ failed: failed.chunks, repaired: repaired.chunks, events })).not.toContain('test-api-key');
  } finally {
    await harness?.close();
    http.closeAllConnections();
    await new Promise<void>((resolve) => http.close(() => resolve()));
    if (previous.data === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = previous.data;
    if (previous.allowlist === undefined) delete process.env.LILKA_MCP_STDIO_ALLOWLIST;
    else process.env.LILKA_MCP_STDIO_ALLOWLIST = previous.allowlist;
    await rm(directory, { recursive: true, force: true });
  }
}, 60_000);

it('recovers an ambiguous hook writer append, then reopens SQLite and deduplicates persisted replay', async () => {
  const { HookLifecycleTraceWriter } = await import('@/server/lilka/messages/outbound/adapters/hook-lifecycle-trace.writer');
  const { ExecutionTraceService } = await import('@/server/lilka/messages/journal/application/services/execution-trace.service');
  const directory = await mkdtemp(join(tmpdir(), 'lilka-hook-writer-restart-'));
  const previous = process.env.LILKA_DATA_DIR;
  process.env.LILKA_DATA_DIR = directory;
  const databasePath = join(directory, 'restart.sqlite');
  let harness: Awaited<ReturnType<typeof createLilkaAppHarness>> | undefined;
  let app: Awaited<ReturnType<typeof createLilkaAppHarness>>['app'] | undefined;
  try {
    harness = await createLilkaAppHarness({ skipSeeds: true, listen: false, dataDir: directory, databasePath });
    app = harness.app;
    let db = app.get(DataSource);
    const project = await db.getRepository('ProjectEntity').save({ name: 'Writer restart fixture', localFolderPath: directory });
    const service = app.get(ExecutionTraceService);
    let unavailable = true;
    const writer = new HookLifecycleTraceWriter(db, {
      appendExecutionEvent: async (...args: Parameters<typeof service.appendExecutionEvent>) => {
        const result = await service.appendExecutionEvent(...args);
        if (unavailable) throw new Error('SYNTHETIC_LOST_ACK');
        return result;
      },
      closeExecution: service.closeExecution.bind(service),
    } as any);
    const runtime = {
      hookExecutionId: randomUUID(),
      actionExecutionId: randomUUID(),
      actionId: randomUUID(),
      planRevision: 'fixture-1',
      event: 'tool_calling_after',
      status: 'completed',
      attempt: 1,
      condition: null,
      effectTypes: [],
      identity: {},
      errorCode: null,
      cancellationReason: null,
    } as const;
    const boundary = { boundary: 'tool', phase: 'after', operationId: randomUUID(), runId: randomUUID(), projectId: project.id } as any;
    await expect(writer.record(runtime as any, boundary)).rejects.toThrow('SYNTHETIC_LOST_ACK');
    expect((await db.query("SELECT * FROM trace_event_entity WHERE type='hook.action.completed'")).length).toBe(1);
    unavailable = false;
    await writer.flush({ ...boundary, boundary: 'run', phase: 'after' });
    expect((await db.query("SELECT * FROM trace_event_entity WHERE type='hook.action.completed'")).length).toBe(1);
    await harness.close();
    harness = undefined;
    app = undefined;
    harness = await createLilkaAppHarness({ skipSeeds: true, listen: false, dataDir: directory, databasePath });
    app = harness.app;
    db = app.get(DataSource);
    const reopened = new HookLifecycleTraceWriter(db, app.get(ExecutionTraceService));
    await reopened.record(runtime as any, boundary);
    expect((await db.query("SELECT * FROM trace_event_entity WHERE type='hook.action.completed'")).length).toBe(1);
    const [trace] = await db.query('SELECT status FROM execution_trace_entity WHERE generationRunId=?', [boundary.runId]);
    expect(trace.status).toBe('completed');
  } finally {
    await harness?.close();
    if (previous === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
}, 60_000);
