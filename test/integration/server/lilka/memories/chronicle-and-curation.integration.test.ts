import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { generateText, jsonSchema, tool } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { DataSource } from 'typeorm';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { CurationBatchService } from '@/server/lilka/memories/domain/services/curation-batch.service';
import { curationCompletionState } from '@/server/lilka/memories/domain/services/curation-completion';
import { CurationSourceAccessService } from '@/server/lilka/memories/domain/services/curation-source-access.service';
import { CancelTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/cancel-task.use-case';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import { DotAgentsScriptToolsSeed } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { createLilkaAppHarness } from '../../../../harnesses/lilka-server.harness';

describe('Chronicle generation and curation completion', () => {
  it('generates a grounded Chronicle through SDK callback and rejects changed account, disabled consent and cancelled lease', async () => {
    const harness = await createLilkaAppHarness({
      skipSeeds: true,
      listen: false,
      prefix: 'lilka-chronicle-generation',
    });
    try {
      const db = harness.dataSource;
      const principalA = randomUUID();
      const principalB = randomUUID();
      let activePrincipal = principalA;
      const settings = db.getRepository('HistorySettingEntity');
      const setting = await settings.save({
        principalId: principalA,
        scopeType: 'user',
        scopeId: principalA,
        deviceId: randomUUID(),
        chroniclesEnabled: true,
        policy: HistoryPolicySchema.parse({ enabled: true }),
        rules: [],
        version: 1,
        enabledAfter: new Date(),
        captureState: 'disabled',
      });
      const source = await db.getRepository('HistorySourceEntity').save({
        principalId: principalA,
        deviceId: setting.deviceId,
        sourceKey: randomUUID(),
        kind: 'computer-history',
        projectId: null,
        policyVersion: 1,
        hash: 'a'.repeat(64),
        observedAt: new Date(),
        localDate: '2026-10-17',
        textPath: 'fixture-only',
        screenshotPath: null,
        byteSize: 40,
        state: 'available',
      });
      const history = {
        principal: async () => activePrincipal,
        setting: async () => settings.findOneByOrFail({ principalId: activePrincipal, scopeType: 'user', scopeId: activePrincipal }),
        readSource: async (id: string) => ({
          source: await db.getRepository('HistorySourceEntity').findOneByOrFail({ id, principalId: activePrincipal }),
          content: { text: 'QA_SOURCE: synthetic decision accepted' },
        }),
      };
      const batches = harness.app.get(CurationBatchService);
      const access = harness.app.get(CurationSourceAccessService);
      Object.assign(access, { history });
      await harness.app.get(DotAgentsScriptToolsSeed).runBootstrap();
      await harness.app.get(DotAgentsToolLoaderService).loadUserScriptTools();
      const definition = harness.app.get(ToolRegistryContract).get('publish_chronicle')!;
      expect(definition.execute).toBeDefined();
      const batch = await batches.enqueue({
        authority: { principalId: principalA, target: { type: MemoryStoreScopeType.USER, id: principalA }, policyVersion: 1, capturePolicyVersion: 1 },
        purpose: 'chronicle',
        sources: [{ id: source.id, kind: 'computer-history', hash: source.hash, observedAt: source.observedAt.toISOString(), localDate: source.localDate }],
      });
      const lease = await batches.claim(batch.id, principalA);
      const task = await db
        .getRepository('TaskEntity')
        .save({ input: 'Synthetic Chronicle generation', status: 'running', triggerExecution: { curation: lease!.authority } });
      const publication = {
        localDate: source.localDate,
        baseRevision: 0,
        summary: 'Synthetic decision accepted',
        sourceIds: [source.id],
        entries: [{ kind: 'decision', text: 'Synthetic decision accepted', sourceIds: [source.id] }],
      };
      let callbacks = 0;
      const model = new MockLanguageModelV3({
        doGenerate: async () => ({
          content: [{ type: 'tool-call', toolCallId: 'publish-fixture', toolName: 'publish_chronicle', input: JSON.stringify(publication) }],
          finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
          usage: { inputTokens: { total: 8 }, outputTokens: { total: 6 } },
          warnings: [],
        }),
      });
      const result = await generateText({
        model,
        prompt: 'Generate only the source-grounded Chronicle. QA_SOURCE: synthetic decision accepted',
        tools: {
          publish_chronicle: tool({
            inputSchema: jsonSchema<any>(definition.parametersSchema as any),
            execute: async (input) => {
              callbacks++;
              return definition.execute!(input, undefined, { taskId: task.id });
            },
          }),
        },
      });
      expect(callbacks).toBe(1);
      expect(result.toolResults).toHaveLength(1);
      const rows = await db.getRepository('ChronicleEntity').find();
      expect(rows).toHaveLength(1);
      expect(rows[0].scopeId).toBe(principalA);
      expect(rows[0].entries).toEqual(publication.entries);
      activePrincipal = principalB;
      await expect(access.publish(task.id, publication)).rejects.toThrow('account changed');
      activePrincipal = principalA;
      await settings.update(setting.id, { chroniclesEnabled: false });
      await expect(access.publish(task.id, publication)).rejects.toThrow('Chronicles disabled');
      await settings.update(setting.id, { chroniclesEnabled: true, policy: HistoryPolicySchema.parse({ enabled: false }) });
      await expect(access.publish(task.id, publication)).rejects.toThrow('Computer History disabled');
      await settings.update(setting.id, { policy: HistoryPolicySchema.parse({ enabled: true }) });
      const cancelled = await harness.app.get(CancelTaskUseCase).execute(task.id);
      expect(cancelled?.status).toBe('cancelled');
      await expect(access.publish(task.id, publication)).rejects.toThrow('active running task');
      await batches.finish(batch.id, lease!.leaseToken!, 'unknown');
      await expect(access.publish(task.id, publication)).rejects.toThrow();
      expect(await db.getRepository('ChronicleEntity').count()).toBe(1);
      expect((await settings.findOneByOrFail({ id: setting.id })).captureState).toBe('disabled');
    } finally {
      await harness.close();
    }
  }, 60_000);

  it('retains provider uncertainty and failure even when an acknowledged handoff completes the task', async () => {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [CurationBatchEntity, MemoryCurationWriteEntity],
    }).initialize();
    try {
      const batches = new CurationBatchService(db);
      const writes = db.getRepository(MemoryCurationWriteEntity);
      for (const [status, expected] of [
        ['unknown', 'unknown'],
        ['running', 'unknown'],
        ['failed', 'partial'],
        ['completed', 'completed'],
      ] as const) {
        const owner = randomUUID();
        const sourceId = randomUUID();
        const batch = await batches.enqueue({
          purpose: 'memory',
          authority: { principalId: owner, target: { type: MemoryStoreScopeType.USER, id: owner }, policyVersion: 1 },
          sources: [
            {
              id: sourceId,
              kind: 'conversation',
              hash: 'a'.repeat(64),
              observedAt: new Date().toISOString(),
              localDate: '2026-09-08',
            },
          ],
        });
        const claimed = await batches.claim(batch.id, owner);
        expect(claimed).not.toBeNull();
        for (const backend of [MemoryBackendKind.OPERATIONAL, MemoryBackendKind.INVESTIGATIVE]) {
          await writes.save(
            writes.create({
              taskId: randomUUID(),
              triggerExecutionId: randomUUID(),
              batchId: batch.id,
              backend,
              scopeType: MemoryStoreScopeType.USER,
              scopeId: owner,
              operation: 'synthetic-operation',
              requestHash: randomUUID(),
              sourceIds: [sourceId],
              status: backend === MemoryBackendKind.OPERATIONAL ? 'completed' : status,
            }),
          );
        }
        const before = await writes.findBy({ batchId: batch.id });
        const completion = curationCompletionState(claimed!, true, before, []);
        expect(await batches.finish(batch.id, claimed!.leaseToken!, completion)).toBe(expected);
        expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batch.id })).state).toBe(expected);
        const after = await writes.findBy({ batchId: batch.id });
        expect(after.map((row) => [row.id, row.status, row.sourceIds])).toEqual(before.map((row) => [row.id, row.status, row.sourceIds]));
      }
    } finally {
      await db.destroy();
    }
  });
});
