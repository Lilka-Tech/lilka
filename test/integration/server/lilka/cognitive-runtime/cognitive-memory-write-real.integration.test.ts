import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateText, jsonSchema, stepCountIs, tool } from 'ai';
import { wrapCognitiveMemoryTools } from '@/server/lilka/cognitive-runtime/application/services/cognitive-memory-write-tools';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { MemoryRuntimeCatalogService } from '@/server/lilka/memories/domain/services/memory-runtime-catalog.service';
import { MemoryRuntimeInstallService } from '@/server/lilka/memories/domain/services/memory-runtime-install.service';
import { MemoryStorePathService } from '@/server/lilka/memories/domain/services/memory-store-path.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { MemoryTools } from '@/server/lilka/tools/outbound/tools/lilka/memory.tools';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';
import { createRealLmStudioHarness } from '../../../../fixtures/cognitive-runtime/real-lmstudio-harness';

const logger = { info() {}, warn() {}, error() {}, debug() {} };
describe.skipIf(process.env.LILKA_COGNITIVE_LMSTUDIO !== '1')('CRU-18 real generative controller and configured memory writer', () => {
  test('authors an actual memory tool call through LM Studio, writes through MemoryTools and reads it after gateway restart', async () => {
    const harness = await createRealLmStudioHarness();
    const directory = await mkdtemp(join(tmpdir(), 'lilka-cognitive-writer-'));
    const runtimes = new MemoryRuntimeInstallService(logger as never, new MemoryRuntimeCatalogService());
    const paths = new MemoryStorePathService(join(directory, 'users'), join(directory, 'projects'));
    const createGateway = () => new ScopedMemoryMcpGateway(logger as never, paths, runtimes, new MemoryMcpToolPolicyService());
    let gateway = createGateway();
    const principal = randomUUID();
    const marker = `WRITER_${randomUUID().replaceAll('-', '')}`;
    const path = 'notes/explicit-writer.md';
    const definitions = new Map<string, ToolDefinition>();
    const authored: unknown[] = [];
    new MemoryTools(
      { register: (name: string, definition: ToolDefinition) => definitions.set(name, definition) } as never,
      gateway,
      { execute: async () => ({ id: principal }) } as never,
      { execute: async ({ write }: { write: () => Promise<unknown> }) => write() } as never,
      { findOne: async () => null } as never,
      { findOne: async () => null } as never,
    ).registerAll();
    const definition = definitions.get('write_operational_memory')!;
    const policy = CognitivePolicySchema.parse({
      version: 1,
      controller: 'generative',
      routes: {
        loop: { engines: [{ kind: 'model', id: harness.model.id }], timeoutMs: 90_000 },
        memory_write: { engines: [{ kind: 'model', id: harness.model.id }], timeoutMs: 90_000 },
      },
    });
    const signal = AbortSignal.timeout(180_000);
    try {
      const catalog = await gateway.listTools({
        backend: MemoryBackendKind.OPERATIONAL,
        scope: { type: MemoryStoreScopeType.USER, id: principal },
        access: ['write'],
      });
      const providerTool = catalog.find((item) => item.name === 'memory_write_page');
      expect(providerTool).toBeDefined();
      const tools = wrapCognitiveMemoryTools({
        policy,
        models: harness.router,
        abortSignal: signal,
        onArgumentsAuthored: (event) => {
          authored.push(event);
        },
        tools: {
          write_operational_memory: tool({
            description: `${definition.description} Available provider operation: ${JSON.stringify(providerTool)}`,
            inputSchema: jsonSchema<Record<string, unknown>>(definition.parametersSchema),
            execute: (input, options) => definition.execute!(input, options.abortSignal),
          }),
        },
      });
      const result = await generateText({
        model: harness.router.createModel(policy, 'loop', {}),
        tools,
        toolChoice: 'required',
        stopWhen: stepCountIs(1),
        prompt: `Persist this user memory using write_operational_memory. scopeType=user, operation=memory_write_page, arguments.path=${path}, arguments.body must contain this exact verification token: ${marker}. Preserve the token and path exactly. Do not add sourceIds.`,
        maxOutputTokens: 4096,
        maxRetries: 0,
        abortSignal: signal,
      });
      if (result.toolResults.length !== 1) {
        console.info(
          result.steps
            .flatMap((step) => step.content)
            .filter((part) => part.type === 'tool-error')
            .map((part) => ({ type: part.type, error: part.error instanceof Error ? part.error.message : 'unknown_tool_failure' })),
        );
      }
      expect(result.toolResults).toHaveLength(1);
      expect(authored).toHaveLength(1);
      expect(authored[0]).toMatchObject({
        toolName: 'write_operational_memory',
        input: { scopeType: 'user', operation: 'memory_write_page', arguments: { path } },
      });
      await gateway.onModuleDestroy();
      gateway = createGateway();
      const read = await gateway.callTool({
        backend: MemoryBackendKind.OPERATIONAL,
        scope: { type: MemoryStoreScopeType.USER, id: principal },
        access: ['read'],
        name: 'memory_read_page',
        args: { path },
        abortSignal: signal,
      });
      expect(JSON.stringify(read)).toContain(marker);
      console.info(JSON.stringify({ model: harness.modelName, boundary: 'actual-loop-writer-memorytools-persist-reopen', status: 'PASS' }));
    } finally {
      await gateway.onModuleDestroy();
      await harness.close();
      await rm(directory, { recursive: true, force: true });
    }
  }, 200_000);
});
