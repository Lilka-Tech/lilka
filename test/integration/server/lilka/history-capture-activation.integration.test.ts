import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { MemoryEngineMigrationService } from '@/server/lilka/memories/domain/services/memory-engine-migration.service';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { HistoryRouter } from '@/server/lilka/memories/inbound/routers/history.router';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { createLilkaSqliteDataSource } from '../../../shared/lilka-sqlite-test-db';

it('activates capture using the actual USER engine extraction agency and model override, rejecting invalid states before saving', async () => {
  const db = await createLilkaSqliteDataSource().initialize();
  try {
    const principal = randomUUID(),
      agencyId = randomUUID(),
      modelId = randomUUID(),
      agentId = randomUUID(),
      entry = randomUUID();
    let active = principal,
      saved = 0;
    const history = {
      principal: async () => active,
      setting: async () => ({ id: 'setting', version: 1, principalId: principal, policy: { enabled: false }, chroniclesEnabled: false, rules: [] }),
      configure: async () => {
        saved++;
      },
    };
    const engines = new MemoryEngineStoreService(db);
    const migration = new MemoryEngineMigrationService(db, engines);
    const input = { backend: 'operational', scope: { type: 'user', id: principal } } as any;
    const effective = await engines.read(input);
    const provider = await db.getRepository(ProviderEntity).save({ name: 'fixture', baseUrl: 'http://127.0.0.1' });
    await db.getRepository(ModelEntity).save({ id: modelId, provider, name: 'Vision fixture', supportsTools: true, inputModalities: ['image', 'text'] } as any);
    // Agent has no default model: positive result must consume extraction.modelRef.
    await db.getRepository(AgentEntity).save({ id: agentId, name: 'Curator fixture' } as any);
    await db.getRepository(AgencyEntity).save({ id: agencyId, name: 'Explicit capture agency', description: 'fixture', entryStepId: entry } as any);
    await db.getRepository(StepEntity).save([
      { id: entry, agencyId, agentId, name: 'Extract', curationStage: 'operational', stepKind: 'normal' },
      { id: randomUUID(), agencyId, name: 'Done', stepKind: 'final' },
      { id: randomUUID(), agencyId, name: 'Failed', stepKind: 'fail' },
    ] as any);
    const document = structuredClone(effective.revision.document);
    const extraction = document.stages.find((stage) => stage.kind === 'extraction')!;
    extraction.options.agencyId = agencyId;
    extraction.modelRef = modelId;
    const revision = { ...effective.revision, document };
    await db.query('UPDATE memory_engine_revisions SET payload=? WHERE id=?', [JSON.stringify(revision), revision.id]);
    const service = new HistoryCurationService(
      db,
      history as any,
      {} as any,
      { get: (token: any) => (token === MemoryEngineStoreService ? engines : migration) } as any,
      {} as any,
    );
    const router = new HistoryRouter(history as any, service, { sync: async () => {} } as any, {} as any);
    router.overview = async () => ({}) as any;
    const activate = () => router.configure({ policy: { enabled: true }, processingDisclosureAccepted: true } as any);
    await activate();
    expect(saved).toBe(1);
    expect((await service.validateCaptureActivation(principal))[0]?.modelId).toBe(modelId);
    await db.getRepository(ModelEntity).update(modelId, { inputModalities: ['text'] });
    await expect(activate()).rejects.toThrow('image-capable');
    expect(saved).toBe(1);
    await db.getRepository(ModelEntity).update(modelId, { inputModalities: ['image'] });
    const binding = { ...effective.binding, configuration: { ...effective.binding.configuration, enabled: false } };
    await db.query('UPDATE memory_engine_bindings SET payload=? WHERE scope=?', [JSON.stringify(binding), `user:${principal}`]);
    await expect(activate()).rejects.toThrow('disabled');
    expect(saved).toBe(1);
    await db.query('UPDATE memory_engine_bindings SET payload=? WHERE scope=?', [JSON.stringify(effective.binding), `user:${principal}`]);
    await db.query('INSERT INTO memory_engine_imports VALUES (?,?)', [`user:${principal}`, JSON.stringify({ state: 'pending-review' })]);
    await expect(activate()).rejects.toThrow('import requires review');
    expect(saved).toBe(1);
    await db.query('DELETE FROM memory_engine_imports');
    const preview = migration.preview.bind(migration);
    migration.preview = async () => ({ pending: true }) as any;
    await expect(activate()).rejects.toThrow('migration requires resolution');
    expect(saved).toBe(1);
    migration.preview = preview;
    const withoutAgency = structuredClone(revision);
    delete withoutAgency.document.stages.find((stage) => stage.kind === 'extraction')!.options.agencyId;
    await db.query('UPDATE memory_engine_revisions SET payload=? WHERE id=?', [JSON.stringify(withoutAgency), revision.id]);
    await expect(activate()).rejects.toThrow('agency is not configured');
    expect(saved).toBe(1);
    await db.query('UPDATE memory_engine_revisions SET payload=? WHERE id=?', [JSON.stringify(revision), revision.id]);
    await db.getRepository(ModelEntity).update(modelId, { supportsTools: false });
    await expect(activate()).rejects.toThrow('tool-capable');
    expect(saved).toBe(1);
    await db.getRepository(ModelEntity).update(modelId, { supportsTools: true });
    const original = service.validateAgency.bind(service);
    service.validateAgency = async (...args) => {
      const result = await original(...args);
      active = randomUUID();
      return result;
    };
    await expect(activate()).rejects.toThrow('account changed');
    expect(saved).toBe(1);
  } finally {
    await db.destroy();
  }
});
