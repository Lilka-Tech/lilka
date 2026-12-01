import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateText, jsonSchema, tool } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { DataSource } from 'typeorm';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { CurationBatchService } from '@/server/lilka/memories/domain/services/curation-batch.service';
import { CurationSourceAccessService } from '@/server/lilka/memories/domain/services/curation-source-access.service';
import { CancelTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/cancel-task.use-case';
import { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import { MemoryTools } from '@/server/lilka/tools/outbound/tools/lilka/memory.tools';
import { createAgencyE2EServer } from '../../../../e2e/lilka/agency/setup';

it('generates a grounded Chronicle through SDK callback and rejects changed account, disabled consent and cancelled lease', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-chronicle-generation-'));
  const previous = process.env.LILKA_DATA_DIR;
  process.env.LILKA_DATA_DIR = directory;
  let app: Awaited<ReturnType<typeof createAgencyE2EServer>>['app'] | undefined;
  try {
    app = (await createAgencyE2EServer({ databasePath: join(directory, 'chronicles.sqlite') })).app;
    const db = app.get(DataSource);
    const principalA = randomUUID(),
      principalB = randomUUID();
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
    // Synthetic identity/body seams; authorization, leases, evidence, SDK dispatch and publication are real.
    const history = {
      principal: async () => activePrincipal,
      setting: async () => settings.findOneByOrFail({ principalId: activePrincipal, scopeType: 'user', scopeId: activePrincipal }),
      readSource: async (id: string) => ({
        source: await db.getRepository('HistorySourceEntity').findOneByOrFail({ id, principalId: activePrincipal }),
        content: { text: 'QA_SOURCE: synthetic decision accepted' },
      }),
    };
    const batches = app.get(CurationBatchService);
    const access = app.get(CurationSourceAccessService);
    Object.assign(access, { history });
    app.get(MemoryTools).registerAll();
    const definition = app.get(ToolRegistryContract).get('publish_chronicle')!;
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
            return definition.execute!({ ...input, __activeTaskId: task.id });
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
    const cancelled = await app.get(CancelTaskUseCase).execute(task.id);
    expect(cancelled?.status).toBe('cancelled');
    await expect(access.publish(task.id, publication)).rejects.toThrow('active running task');
    await batches.finish(batch.id, lease!.leaseToken!, 'unknown');
    await expect(access.publish(task.id, publication)).rejects.toThrow();
    expect(await db.getRepository('ChronicleEntity').count()).toBe(1);
    expect((await settings.findOneByOrFail({ id: setting.id })).captureState).toBe('disabled');
  } finally {
    await app?.close();
    if (previous === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
}, 60_000);
