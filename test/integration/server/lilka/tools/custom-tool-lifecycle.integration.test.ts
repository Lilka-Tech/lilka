import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Column, DataSource, Entity, PrimaryColumn } from 'typeorm';
import { CustomToolCatalogService } from '@/server/lilka/tools/application/services/custom-tool-catalog.service';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import {
  CustomToolApprovalEntity,
  CustomToolExecutionTraceEntity,
  CustomToolMcpBindingEntity,
  CustomToolPackEntity,
  CustomToolRevisionEntity,
  CustomToolSecretEntity,
} from '@/server/lilka/tools/domain/entities/custom-tool-support.entities';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { ToolGroupEntity } from '@/server/lilka/tools/domain/entities/tool-group.entity';

@Entity('agent_tool_fixture')
class FixtureToolPermission {
  @PrimaryColumn({ type: 'varchar' }) agentId!: string;
  @PrimaryColumn({ type: 'varchar' }) toolId!: string;
  @Column({ type: 'varchar' }) projectId!: string;
}

const projectId = '11111111-1111-4111-8111-111111111111';

describe('custom tool persisted lifecycle', () => {
  let dataSource: DataSource | undefined;
  let fixtureServer: Server | undefined;
  let tempDir: string | undefined;

  afterEach(async () => {
    if (fixtureServer) await new Promise<void>((resolve) => fixtureServer?.close(() => resolve()));
    if (dataSource?.isInitialized) await dataSource.destroy();
    if (tempDir) await rm(tempDir, { recursive: true, force: true });
  });

  it('persists create, immutable revision, approval, association, execution trace and reload in temporary SQLite', async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'lilka-custom-tool-lifecycle-'));
    const database = join(tempDir, 'lifecycle.sqlite');
    const entities = [
      ToolEntity,
      ToolGroupEntity,
      CustomToolPackEntity,
      CustomToolRevisionEntity,
      CustomToolSecretEntity,
      CustomToolMcpBindingEntity,
      CustomToolApprovalEntity,
      CustomToolExecutionTraceEntity,
      FixtureToolPermission,
    ];
    dataSource = await new DataSource({
      type: 'sqlite',
      database,
      entities,
      synchronize: true,
    }).initialize();
    fixtureServer = createServer((request, response) => {
      response.setHeader('content-type', 'application/json');
      response.end(
        JSON.stringify({
          echoed: new URL(request.url ?? '/', 'http://fixture').searchParams.get('value'),
        }),
      );
    });
    await new Promise<void>((resolve) => fixtureServer?.listen(0, '127.0.0.1', () => resolve()));
    const address = fixtureServer.address();
    if (!address || typeof address === 'string') throw new Error('fixture server did not bind');

    const tools = dataSource.getRepository(ToolEntity);
    const groups = dataSource.getRepository(ToolGroupEntity);
    const packs = dataSource.getRepository(CustomToolPackEntity);
    const revisions = dataSource.getRepository(CustomToolRevisionEntity);
    const secrets = dataSource.getRepository(CustomToolSecretEntity);
    const bindings = dataSource.getRepository(CustomToolMcpBindingEntity);
    const approvals = dataSource.getRepository(CustomToolApprovalEntity);
    const traces = dataSource.getRepository(CustomToolExecutionTraceEntity);
    const catalog = new CustomToolCatalogService(
      tools,
      groups,
      packs,
      revisions,
      secrets,
      bindings,
      approvals,
      traces,
      dataSource.getRepository(FixtureToolPermission) as never,
    );
    const artifact = {
      schemaVersion: 1,
      type: 'tool',
      ref: 'local.echo',
      name: 'Echo local',
      runtimeName: 'echo_local',
      description: 'Echoes one value through a controlled HTTP fixture.',
      version: '1.0.0',
      inputSchema: {
        type: 'object',
        properties: { value: { type: 'string' } },
        required: ['value'],
      },
      outputSchema: {
        type: 'object',
        properties: {
          status: { type: 'number' },
          headers: { type: 'object' },
          body: { type: 'object' },
        },
        required: ['status', 'headers', 'body'],
      },
      executor: {
        type: 'http',
        url: `http://127.0.0.1:${address.port}/echo`,
        method: 'GET',
        headers: {},
        query: { value: '${input.value}' },
        responseType: 'json',
        allowRedirects: false,
        maxRedirects: 0,
      },
      permissions: {
        network: {
          hosts: ['127.0.0.1'],
          protocols: ['http'],
          methods: ['GET'],
          allowRedirects: false,
          allowPrivate: true,
        },
        filesystem: 'none',
        subprocess: false,
        secrets: [],
        limits: {
          timeoutMs: 2000,
          memoryMiB: 64,
          maxInputBytes: 4096,
          maxOutputBytes: 4096,
          maxConcurrency: 1,
        },
      },
      compatibility: {
        platforms: ['darwin', 'linux', 'win32'],
        minLilkaVersion: null,
        enforcement: {},
      },
      publisher: null,
      source: { type: 'local' },
    } as const;

    const created = await catalog.saveTool(projectId, artifact, false);
    const incomingSource = {
      type: 'marketplace',
      catalog: 'public',
      listingId: 'other-listing',
      digest: 'b'.repeat(64),
    };
    await expect(
      catalog.saveTool(projectId, {
        ...artifact,
        version: '9.0.0',
        source: incomingSource,
      }),
    ).rejects.toThrow('another source');
    const sameContent = await catalog.saveTool(projectId, {
      ...artifact,
      source: incomingSource,
    });
    expect(sameContent.id).toBe(created.id);
    expect(sameContent.origin).toEqual(created.origin);
    expect((await tools.findOneByOrFail({ id: created.id })).version).toBe(artifact.version);

    expect(created.status).toBe('review-required');
    await catalog.saveTool(projectId, artifact, false);
    expect(await revisions.countBy({ projectId, toolRef: artifact.ref })).toBe(1);
    const approved = await catalog.approve(projectId, artifact.ref);
    const sharedTool = {
      ...artifact,
      ref: 'shared/member',
      runtimeName: 'shared_member',
      source: { type: 'marketplace', catalog: 'public', listingId: 'standalone', digest: 'c'.repeat(64) },
    };
    await catalog.saveTool(projectId, sharedTool, true);
    const sharedPack = {
      schemaVersion: 1,
      type: 'toolPack',
      ref: 'shared/pack',
      name: 'Shared pack',
      description: 'Shared fixture',
      version: '1.0.0',
      permissions: artifact.permissions,
      tools: [{ ...sharedTool, source: { ...sharedTool.source, listingId: 'pack', digest: 'd'.repeat(64) } }],
    };
    expect((await catalog.savePack(projectId, sharedPack)).status).toBe('ready');
    expect((await tools.findOneByOrFail({ projectId, ref: sharedTool.ref })).packRef).toBeNull();
    // Reproduce the previous installer incorrectly assigning an existing standalone tool to this pack.
    await tools.update({ projectId, ref: sharedTool.ref }, { packRef: sharedPack.ref });
    await catalog.removePack(projectId, sharedPack.ref);
    expect((await tools.findOneByOrFail({ projectId, ref: sharedTool.ref })).origin?.listingId).toBe('standalone');
    const reverseTool = { ...sharedTool, ref: 'reverse/member', runtimeName: 'reverse_member' };
    const reversePack = { ...sharedPack, ref: 'reverse/pack', tools: [{ ...reverseTool, source: { ...reverseTool.source, listingId: 'reverse-pack' } }] };
    await catalog.savePack(projectId, reversePack);
    await catalog.saveTool(projectId, reverseTool);
    await catalog.removePack(projectId, reversePack.ref);
    expect((await tools.findOneByOrFail({ projectId, ref: reverseTool.ref })).packRef).toBeNull();

    expect(approved.status).toBe('ready');
    await catalog.setEnabled(projectId, artifact.ref, false);
    expect((await catalog.approve(projectId, artifact.ref)).status).toBe('disabled');
    await catalog.removeSecret(projectId, artifact.ref, 'QA_MISSING');
    expect((await tools.findOneBy({ id: approved.id }))?.status).toBe('disabled');
    expect((await catalog.saveTool(projectId, artifact, true)).status).toBe('disabled');
    expect((await catalog.setEnabled(projectId, artifact.ref, true)).status).toBe('ready');

    const configuredArtifact = {
      ...artifact,
      ref: 'configured.echo',
      runtimeName: 'configured_echo',
      permissions: { ...artifact.permissions, secrets: ['QA_CONFIG'] },
    };
    expect((await catalog.saveTool(projectId, configuredArtifact, true)).status).toBe('configuration-required');
    await secrets.save(
      secrets.create({
        projectId,
        toolRef: configuredArtifact.ref,
        name: 'QA_CONFIG',
        encryptedValue: 'configuration-presence-fixture',
      }),
    );
    const configuredRevision = await catalog.saveTool(projectId, { ...configuredArtifact, version: '1.0.1' }, true);
    expect(configuredRevision.status).toBe('ready');
    expect((await tools.findOneBy({ id: configuredRevision.id }))?.status).toBe('ready');
    expect((await catalog.saveTool(projectId, { ...configuredArtifact, version: '1.0.2' }, false)).status).toBe('review-required');
    expect(
      (
        await catalog.saveTool(
          projectId,
          {
            ...configuredArtifact,
            version: '1.0.3',
            permissions: {
              ...configuredArtifact.permissions,
              secrets: ['QA_CONFIG', 'QA_NEW'],
            },
          },
          true,
        )
      ).status,
    ).toBe('configuration-required');
    await catalog.setEnabled(projectId, configuredArtifact.ref, false);
    expect((await catalog.saveTool(projectId, { ...configuredArtifact, version: '1.0.4' }, true)).status).toBe('disabled');

    const revokedArtifact = {
      ...artifact,
      ref: 'revoked.echo',
      runtimeName: 'revoked_echo',
      source: {
        type: 'marketplace',
        catalog: 'public',
        listingId: 'owned-test',
        digest: 'a'.repeat(64),
      },
    };
    const revoked = await catalog.saveTool(projectId, revokedArtifact, true);
    await catalog.applyRevocations([
      {
        listingVersionId: 'owned-version',
        artifactRef: revoked.ref!,
        version: revoked.version!,
        digest: revoked.digest!,
        reason: 'test',
      },
    ]);
    for (const status of ['suspended', 'incompatible', 'entitlement-required', 'update-available'] as const) {
      await tools.update(revoked.id, { status });
      expect((await catalog.setEnabled(projectId, revoked.ref!, false)).status).toBe(status);
      expect((await catalog.setEnabled(projectId, revoked.ref!, true)).status).toBe(status);
      expect((await catalog.approve(projectId, revoked.ref!)).status).toBe(status);
      expect((await catalog.saveTool(projectId, revokedArtifact, true)).status).toBe(status);
    }
    await tools.update(revoked.id, { status: 'suspended' });
    const newRevision = await catalog.saveTool(projectId, { ...revokedArtifact, version: '1.0.1' }, false);
    expect(newRevision.status).toBe('review-required');
    expect((await catalog.approve(projectId, revoked.ref!)).status).toBe('ready');

    await dataSource.query('INSERT INTO agent_tool_fixture(agentId, projectId, toolId) VALUES (?, ?, ?)', ['agent-a', projectId, approved.id]);

    await expect(catalog.remove(projectId, artifact.ref, false)).rejects.toThrow('associada');
    const protectedPack = await catalog.savePack(projectId, {
      schemaVersion: 1,
      type: 'toolPack',
      ref: 'protected-pack',
      name: 'Protected pack',
      description: 'Dependency message test',
      version: '1.0.0',
      permissions: artifact.permissions,
      tools: [artifact],
    });
    await expect(catalog.remove(projectId, artifact.ref, false)).rejects.toThrow('pack');
    await catalog.removePack(projectId, protectedPack.ref, false);
    expect(await tools.findOneBy({ id: approved.id })).not.toBeNull();
    await expect(catalog.remove(projectId, artifact.ref, false)).rejects.toThrow('associada');

    const runtime = new CustomToolRuntimeService(
      {
        findOneBy: async () => ({ id: projectId, localFolderPath: tempDir }),
      } as never,
      tools,
      secrets,
      bindings,
      { findOneBy: async () => null } as never,
      { listTools: async () => [], executeTool: async () => null } as never,
      {} as never,
      traces,
      approvals,
    );
    const executed = await runtime.executeByRefDetailed(projectId, artifact.ref, { value: 'persisted' });
    expect(executed.output).toMatchObject({
      status: 200,
      body: { echoed: 'persisted' },
    });
    expect(executed.trace).toMatchObject({
      source: 'workshop',
      status: 'succeeded',
      version: '1.0.0',
      digest: approved.digest,
    });

    const leafArtifact = {
      ...artifact,
      ref: 'internal.leaf',
      runtimeName: 'internal_leaf',
      name: 'Internal leaf',
    };
    const parentArtifact = {
      ...artifact,
      ref: 'internal.parent',
      runtimeName: 'internal_parent',
      name: 'Internal parent',
      executor: {
        type: 'composition',
        nodes: [{ id: 'leaf', toolRef: leafArtifact.ref }],
      },
    };
    const internalPack = {
      schemaVersion: 1,
      type: 'toolPack',
      ref: 'internal.pack',
      name: 'Internal pack',
      description: 'Atomic internal edges',
      version: '1.0.0',
      tools: [leafArtifact, parentArtifact],
      permissions: artifact.permissions,
    };
    await catalog.savePack(projectId, internalPack);
    const outside = await catalog.saveTool(
      projectId,
      {
        ...parentArtifact,
        ref: 'outside.consumer',
        runtimeName: 'outside_consumer',
        name: 'Outside consumer',
      },
      true,
    );
    const leaf = (await tools.findOneBy({ projectId, ref: leafArtifact.ref }))!;
    await dataSource.query('INSERT INTO agent_tool_fixture(agentId, projectId, toolId) VALUES (?, ?, ?)', ['owned-internal', projectId, leaf.id]);
    const preview = await catalog.packDependencies(projectId, internalPack.ref);
    expect(preview.tools).toHaveLength(2);
    const leafPreview = preview.tools.find((tool) => tool.ref === leafArtifact.ref)!;
    expect(leafPreview.grantedAgents).toEqual(['owned-internal']);
    expect(leafPreview.dependentTools.map((tool) => tool.ref)).toEqual([outside.ref]);
    expect(leafPreview.dependentPacks).toEqual([]);
    await expect(catalog.packDependencies('other-project', internalPack.ref)).rejects.toThrow('not found');
    await expect(catalog.removePack(projectId, internalPack.ref, false)).rejects.toThrow('associadas');
    const existingTrace = (await traces.findOneBy({ id: executed.trace.id }))!;
    await traces.save(
      traces.create({
        ...existingTrace,
        id: crypto.randomUUID(),
        toolRef: leafArtifact.ref,
      }),
    );
    const revisionCount = await revisions.count();
    const traceCount = await traces.count();
    await dataSource.query(
      `CREATE TRIGGER fail_owned_pack_delete BEFORE DELETE ON "${packs.metadata.tableName}" BEGIN SELECT RAISE(ABORT, 'owned pack SQL failure'); END`,
    );
    await expect(catalog.removePack(projectId, internalPack.ref, true)).rejects.toThrow('owned pack SQL failure');
    expect(await packs.findOneBy({ projectId, ref: internalPack.ref })).not.toBeNull();
    for (const ref of [leafArtifact.ref, parentArtifact.ref, outside.ref!]) expect(await tools.findOneBy({ projectId, ref })).not.toBeNull();
    expect(await revisions.count()).toBe(revisionCount);
    expect(await traces.count()).toBe(traceCount);
    expect((await dataSource.query('SELECT count(*) AS count FROM agent_tool_fixture WHERE toolId = ?', [leaf.id]))[0].count).toBe(1);
    await dataSource.query('DROP TRIGGER fail_owned_pack_delete');
    await catalog.remove(projectId, outside.ref!, false);
    await dataSource.query('DELETE FROM agent_tool_fixture WHERE toolId = ?', [leaf.id]);
    await catalog.removePack(projectId, internalPack.ref, false);
    expect(await packs.findOneBy({ projectId, ref: internalPack.ref })).toBeNull();
    for (const ref of [leafArtifact.ref, parentArtifact.ref]) {
      expect(await tools.findOneBy({ projectId, ref })).toBeNull();
      expect(await revisions.countBy({ projectId, toolRef: ref })).toBe(0);
      expect(await traces.countBy({ projectId, toolRef: ref })).toBe(0);
    }
    expect(await tools.findOneBy({ id: approved.id })).not.toBeNull();

    await dataSource.destroy();
    dataSource = await new DataSource({
      type: 'sqlite',
      database,
      entities,
      synchronize: false,
    }).initialize();
    expect(await dataSource.getRepository(ToolEntity).findOneBy({ projectId, ref: artifact.ref })).toMatchObject({
      status: 'ready',
      runtimeName: 'echo_local',
    });
    expect(await dataSource.getRepository(CustomToolRevisionEntity).countBy({ projectId, toolRef: artifact.ref })).toBe(1);
    expect(await dataSource.getRepository(CustomToolApprovalEntity).countBy({ projectId, toolRef: artifact.ref })).toBe(1);
    expect(await dataSource.getRepository(CustomToolExecutionTraceEntity).countBy({ projectId, toolRef: artifact.ref })).toBe(1);
    expect(await dataSource.query('SELECT toolId FROM agent_tool_fixture WHERE agentId = ?', ['agent-a'])).toEqual([{ toolId: approved.id }]);
  });
});
