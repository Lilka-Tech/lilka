import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { defaultMemoryEngineDocument } from '@/server/lilka/memories/domain/services/memory-engine-default-document';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { memoryDigest } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

it('offers a versioned default upgrade to existing scopes without mutating legacy or customized bindings', async () => {
  const db = await createLilkaSqliteDataSource().initialize();
  try {
    const store = new MemoryEngineStoreService(db);
    const project = await db.getRepository(ProjectEntity).save({ id: randomUUID(), name: 'Reviewed project' });
    const agency = await db.getRepository(AgencyEntity).save({ name: 'Reviewed extraction executor', description: 'Owned extraction', projectId: project.id });
    const oldTarget = { backend: MemoryBackendKind.OPERATIONAL, project, scope: { type: MemoryStoreScopeType.PROJECT, id: project.id } };
    const existing = await store.read(oldTarget);
    const oldDocument = structuredClone(existing.revision.document);
    oldDocument.stages.find((stage) => stage.kind === 'extraction')!.options.agencyId = agency.id;
    oldDocument.stages.find((stage) => stage.kind === 'extraction')!.modelRef = null;
    oldDocument.stages.find((stage) => stage.kind === 'extraction')!.prompt = 'Legacy reviewed extraction instructions';
    const oldRevision = { ...existing.revision, id: 'system:project:v1', number: 1, document: oldDocument, digest: memoryDigest(JSON.stringify(oldDocument)) };
    await db.query('DELETE FROM memory_engine_revisions WHERE id=?', ['system:project:v2']);
    await db.query('INSERT INTO memory_engine_revisions VALUES (?,?,?,?)', [oldRevision.id, oldRevision.engineId, 1, JSON.stringify(oldRevision)]);
    const oldBinding = { ...existing.binding, revisionId: oldRevision.id };
    await db.query('UPDATE memory_engine_bindings SET payload=? WHERE scope=?', [JSON.stringify(oldBinding), oldBinding.scope]);
    const oldPayload = JSON.stringify(oldRevision),
      oldBindingPayload = JSON.stringify(oldBinding);
    const revisions = await store.listRevisions(oldTarget);
    expect(revisions.some((revision) => revision.id === 'system:project:v2' && revision.number === 2)).toBe(true);
    expect((await store.read(oldTarget)).revision.document).toEqual(oldDocument);
    expect((await db.query('SELECT payload FROM memory_engine_revisions WHERE id=?', [oldRevision.id]))[0].payload).toBe(oldPayload);
    expect((await db.query('SELECT payload FROM memory_engine_bindings WHERE scope=?', [oldBinding.scope]))[0].payload).toBe(oldBindingPayload);
    const freshProject = await db.getRepository(ProjectEntity).save({ id: randomUUID(), name: 'New default project' });
    const freshTarget = { ...oldTarget, project: freshProject, scope: { ...oldTarget.scope, id: freshProject.id } };
    expect((await store.read(freshTarget)).revision.document).toEqual(defaultMemoryEngineDocument(MemoryStoreScopeType.PROJECT));
    const upgrade = await store.createDraft(oldTarget, { sourceRevisionId: 'system:project:v2' });
    const expectedUpgrade = defaultMemoryEngineDocument(MemoryStoreScopeType.PROJECT);
    expectedUpgrade.stages.find((stage) => stage.kind === 'extraction')!.options.agencyId = agency.id;
    expectedUpgrade.stages.find((stage) => stage.kind === 'extraction')!.modelRef = null;
    expect(upgrade.document).toEqual(expectedUpgrade);
    expect(upgrade.sourceRevisionId).toBe('system:project:v2');
    expect((await store.read(oldTarget)).binding).toEqual(oldBinding);
    const edited = structuredClone(upgrade.document);
    edited.stages.find((stage) => stage.kind === 'extraction')!.prompt = 'Project-reviewed custom evidence policy';
    await store.updateDraft(oldTarget, { draftId: upgrade.id, expectedRevision: upgrade.revision, document: edited });
    expect((await store.readDraft(oldTarget, upgrade.id))!.document).toEqual(edited);
    expect((await store.read(oldTarget)).revision.document).toEqual(oldDocument);
    // Simulate an already approved owned customization from an earlier product version.
    const customization = { ...oldRevision, id: randomUUID(), engineId: upgrade.engineId, document: edited, digest: memoryDigest(JSON.stringify(edited)) };
    await db.query('INSERT INTO memory_engine_revisions VALUES (?,?,?,?)', [customization.id, customization.engineId, 1, JSON.stringify(customization)]);
    const customizedBinding = { ...oldBinding, engineId: upgrade.engineId, revisionId: customization.id, revision: 2 };
    await db.query('UPDATE memory_engine_bindings SET revision=?,payload=? WHERE scope=?', [2, JSON.stringify(customizedBinding), oldBinding.scope]);
    await store.listRevisions(oldTarget);
    expect((await store.read(oldTarget)).binding).toEqual(customizedBinding);
    expect((await store.read(oldTarget)).revision.document).toEqual(edited);
  } finally {
    await db.destroy();
  }
});

for (const scopeType of [MemoryStoreScopeType.USER, MemoryStoreScopeType.PROJECT]) {
  it(`keeps ${scopeType} disabled settings and custom hooks intact during a replayable v2 upgrade`, async () => {
    const db = await createLilkaSqliteDataSource().initialize();
    try {
      const ownerId = randomUUID();
      const project =
        scopeType === MemoryStoreScopeType.PROJECT ? await db.getRepository(ProjectEntity).save({ id: ownerId, name: 'Existing upgrade owner' }) : undefined;
      const settings = scopeType === MemoryStoreScopeType.USER ? await db.getRepository(UserSettingsEntity).save({ activeAccountId: ownerId }) : null;
      const target = { backend: MemoryBackendKind.OPERATIONAL, project, scope: { type: scopeType, id: ownerId } };
      const hook = await db.getRepository(HookDefinitionEntity).save({
        ownerType: scopeType,
        ownerId,
        event: 'agent_message_after',
        resolution: 'override',
        enabled: false,
        order: 7,
        revision: 4,
        condition: null,
      });
      const hookBefore = await db.getRepository(HookDefinitionEntity).findOneByOrFail({ id: hook.id });
      const store = new MemoryEngineStoreService(db);
      const initial = await store.read(target);
      const disabled = await store.configure(target, {
        expectedRevision: initial.binding.revision,
        configuration: { enabled: false, maxCandidates: 9, maxCharacters: 17000 },
      });
      // Simulate the persisted v1 revision, including a user-selected SDK model.
      const oldDocument = structuredClone(initial.revision.document);
      const extraction = oldDocument.stages.find((stage) => stage.kind === 'extraction')!;
      extraction.options.agencyId = randomUUID();
      extraction.modelRef = randomUUID();
      extraction.prompt = 'Persisted owner-reviewed extraction prompt';
      const legacy = { ...initial.revision, id: `system:${scopeType}:v1`, number: 1, document: oldDocument, digest: memoryDigest(JSON.stringify(oldDocument)) };
      await db.query('INSERT INTO memory_engine_revisions VALUES (?,?,?,?)', [legacy.id, legacy.engineId, legacy.number, JSON.stringify(legacy)]);
      const binding = { ...disabled.binding, revisionId: legacy.id };
      await db.query('UPDATE memory_engine_bindings SET payload=? WHERE scope=?', [JSON.stringify(binding), binding.scope]);
      const templateBefore = await store.readRevision(target, `system:${scopeType}:v2`);
      const draft = await store.createDraft(target, { sourceRevisionId: `system:${scopeType}:v2`, requestKey: 'reviewed-default-upgrade' });
      const replay = await store.createDraft(target, { sourceRevisionId: `system:${scopeType}:v2`, requestKey: 'reviewed-default-upgrade' });
      expect(replay).toEqual(draft);
      expect((await store.listDrafts(target)).length).toBe(1);
      const nextExtraction = draft.document.stages.find((stage) => stage.kind === 'extraction')!;
      expect(nextExtraction.options.agencyId).toBe(extraction.options.agencyId);
      expect(nextExtraction.modelRef).toBe(extraction.modelRef);
      expect(nextExtraction.prompt).toBe(templateBefore!.document.stages.find((stage) => stage.kind === 'extraction')!.prompt);
      expect(draft.baseBindingRevision).toBe(binding.revision);
      expect(draft.baseRevisionId).toBe(legacy.id);
      expect((await store.read(target)).binding).toEqual(binding);
      expect((await store.read(target)).revision.document).toEqual(oldDocument);
      expect(await db.getRepository(HookDefinitionEntity).findOneByOrFail({ id: hook.id })).toEqual(hookBefore);
      expect(await store.readRevision(target, `system:${scopeType}:v2`)).toEqual(templateBefore);
      const foreignType = scopeType === MemoryStoreScopeType.USER ? MemoryStoreScopeType.PROJECT : MemoryStoreScopeType.USER;
      await expect(store.createDraft(target, { sourceRevisionId: `system:${foreignType}:v2` })).rejects.toThrow('another scope');
      await expect(store.createDraft(target, { sourceRevisionId: legacy.id, requestKey: 'reviewed-default-upgrade' })).rejects.toThrow('request key changed');
      // An explicit owner-supplied document takes precedence over template defaults.
      const explicit = structuredClone(draft.document);
      explicit.stages.find((stage) => stage.kind === 'extraction')!.modelRef = null;
      explicit.stages.find((stage) => stage.kind === 'extraction')!.prompt = 'Explicit reviewed ACP-only instructions';
      const custom = await store.createDraft(target, { sourceRevisionId: `system:${scopeType}:v2`, document: explicit });
      expect(custom.document).toEqual(explicit);
      expect((await store.read(target)).binding).toEqual(binding);
      if (scopeType === MemoryStoreScopeType.USER) {
        await db.getRepository(UserSettingsEntity).update(settings!.id, { activeAccountId: randomUUID() });
        await expect(store.createDraft(target, { sourceRevisionId: `system:${scopeType}:v2` })).rejects.toThrow('account changed');
        expect((await store.listDrafts(target)).length).toBe(2);
      }
    } finally {
      await db.destroy();
    }
  });
}
