import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { ProjectChangeIndexResponseSchema } from '@/server/lilka/change-scopes/inbound/dtos/change-scope.dto';
import { ChangeScopeRouter } from '@/server/lilka/change-scopes/inbound/routers/change-scope.router';
import { ChangeScopesModule } from '@/server/lilka/change-scopes/change-scopes.module';
import { ChangeScopeFreshness, ChangeScopeOwnerKind, ChangeScopeStatus } from '@/server/lilka/change-scopes/domain/enums/change-scope.enum';
import { ChangeScopeRepository } from '@/server/lilka/change-scopes/domain/repositories/change-scope.repository';
import { ChangeSnapshotRepository } from '@/server/lilka/change-scopes/domain/repositories/change-snapshot.repository';
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { createTestApp } from '../setup';

let app: any;
let router: ChangeScopeRouter;
let scopes: ChangeScopeRepository;
let snapshots: ChangeSnapshotRepository;

beforeAll(async () => {
  ({ app } = await createTestApp([ChangeScopesModule, AgentsModule, ProjectsModule]));
  router = app.get(ChangeScopeRouter);
  scopes = app.get(ChangeScopeRepository);
  snapshots = app.get(ChangeSnapshotRepository);
});

afterAll(async () => {
  await app.close();
});

describe('ChangeScopeRouter.queryProjectChangeIndex', () => {
  it('returns schema-valid payloads for agent scopes with empty changedFiles', async () => {
    const projectId = '11111111-1111-4111-8111-111111111111';
    const scope = await scopes.create({
      projectId,
      ownerKind: ChangeScopeOwnerKind.AGENT_RUN,
      agentId: '22222222-2222-4222-8222-222222222222',
      conversationId: '33333333-3333-4333-8333-333333333333',
      generationRunId: '44444444-4444-4444-8444-444444444444',
      repositoryPath: '/tmp/repo',
      destinationBranch: 'main',
      baseSha: 'abc123',
      workspacePath: '/tmp/workspace',
      status: ChangeScopeStatus.FAILED,
      freshness: ChangeScopeFreshness.LIVE,
      lastMeaningfulActivityAt: new Date(),
    });

    const snapshot = await snapshots.create({
      scopeId: scope.id,
      version: 1,
      baseSha: 'abc123',
      diffHash: 'hash',
      changes: [],
      changedFiles: [],
    });
    await scopes.update(scope.id, { latestSnapshotId: snapshot.id });

    const result = await router.queryProjectChangeIndex({ projectId });
    expect(ProjectChangeIndexResponseSchema.parse(result)).toBeDefined();
    expect(result.scopes).toHaveLength(1);
    expect(result.scopes[0]?.changedFiles).toEqual([]);
  });

  it('omits scopes with invalid owner metadata instead of failing the whole query', async () => {
    const projectId = '11111111-1111-4111-8111-111111111222';
    await scopes.create({
      projectId,
      ownerKind: ChangeScopeOwnerKind.AGENT_RUN,
      agentId: '22222222-2222-4222-8222-222222222222',
      conversationId: '',
      generationRunId: '55555555-5555-4555-8555-555555555555',
      repositoryPath: '/tmp/repo',
      destinationBranch: 'main',
      baseSha: 'abc123',
      workspacePath: '/tmp/workspace-invalid',
      status: ChangeScopeStatus.FAILED,
      freshness: ChangeScopeFreshness.LIVE,
      lastMeaningfulActivityAt: new Date(),
    });

    const result = await router.queryProjectChangeIndex({ projectId });
    expect(ProjectChangeIndexResponseSchema.parse(result)).toBeDefined();
    expect(result.scopes).toHaveLength(0);
  });

  it('returns one scope per conversation when legacy rows created duplicates', async () => {
    const projectId = '11111111-1111-4111-8111-111111111333';
    const conversationId = '33333333-3333-4333-8333-333333333334';
    const common = {
      projectId,
      ownerKind: ChangeScopeOwnerKind.AGENT_RUN,
      agentId: '22222222-2222-4222-8222-222222222222',
      conversationId,
      repositoryPath: '/tmp/repo',
      destinationBranch: 'main',
      baseSha: 'abc123',
      workspacePath: '/tmp/workspace-dup',
      status: ChangeScopeStatus.QUIESCENT,
      freshness: ChangeScopeFreshness.LIVE,
    };
    const older = await scopes.create({
      ...common,
      generationRunId: '44444444-4444-4444-8444-444444444441',
      lastMeaningfulActivityAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    const newer = await scopes.create({
      ...common,
      generationRunId: '44444444-4444-4444-8444-444444444442',
      lastMeaningfulActivityAt: new Date('2026-01-02T00:00:00.000Z'),
    });
    for (const scope of [older, newer]) {
      const snapshot = await snapshots.create({
        scopeId: scope.id,
        version: 1,
        baseSha: 'abc123',
        diffHash: `hash-${scope.id}`,
        changes: [{ path: `${scope.id}.ts`, status: 'modified' }],
        changedFiles: [`${scope.id}.ts`],
      });
      await scopes.update(scope.id, { latestSnapshotId: snapshot.id });
    }

    const result = await router.queryProjectChangeIndex({ projectId });
    expect(ProjectChangeIndexResponseSchema.parse(result)).toBeDefined();
    expect(result.scopes).toHaveLength(1);
    expect(result.scopes[0]?.id).toBe(newer.id);
    expect(result.scopes[0]?.owner).toMatchObject({ conversationId });
  });

  it('omits integrated scopes from the Cowork aggregate index but resolves them for the owner query', async () => {
    const projectId = '11111111-1111-4111-8111-111111111444';
    const conversationId = '33333333-3333-4333-8333-333333333335';
    const scope = await scopes.create({
      projectId,
      ownerKind: ChangeScopeOwnerKind.AGENT_RUN,
      agentId: '22222222-2222-4222-8222-222222222222',
      conversationId,
      generationRunId: '44444444-4444-4444-8444-444444444443',
      repositoryPath: '/tmp/repo',
      destinationBranch: 'main',
      baseSha: 'abc123',
      workspacePath: '/tmp/workspace-integrated',
      status: ChangeScopeStatus.QUIESCENT,
      freshness: ChangeScopeFreshness.LIVE,
      integratedAt: new Date('2026-08-24T12:00:00.000Z'),
      lastMeaningfulActivityAt: new Date(),
    });
    const snapshot = await snapshots.create({
      scopeId: scope.id,
      version: 1,
      baseSha: 'abc123',
      diffHash: 'hash-integrated',
      changes: [{ path: 'integrated.ts', status: 'modified' }],
      changedFiles: ['integrated.ts'],
    });
    await scopes.update(scope.id, { latestSnapshotId: snapshot.id, integratedSnapshotId: snapshot.id });

    const index = await router.queryProjectChangeIndex({ projectId });
    expect(index.scopes).toHaveLength(0);

    const ownerScope = await router.queryOwnerChangeScope({ projectId, conversationId });
    expect(ownerScope?.id).toBe(scope.id);
    expect(ownerScope?.readOnly).toBe(true);
    expect(ownerScope?.integratedAt).toBeTruthy();
  });
});
