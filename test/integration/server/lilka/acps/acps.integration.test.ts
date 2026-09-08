import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import * as path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AcpsModule } from '@/server/lilka/acps/acps.module';
import { AcpProviderRepository } from '@/server/lilka/acps/domain/repositories/acp-provider.repository';
import { CreateAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/create-acp-provider.use-case';
import { DeleteAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/delete-acp-provider.use-case';
import { InstallFromRegistryUseCase } from '@/server/lilka/acps/domain/use-cases/install-from-registry.use-case';
import { QueryAcpRegistryUseCase } from '@/server/lilka/acps/domain/use-cases/query-acp-registry.use-case';
import { TestAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/test-acp-provider.use-case';
import { UpdateAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/update-acp-provider.use-case';
import { CreateAcpProviderSchema } from '@/server/lilka/acps/inbound/dtos/acp-provider.dto';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { ProjectSyncMappingEntity } from '@/server/lilka/projects/domain/entities/project-sync-mapping.entity';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { ToolBootstrapService } from '@/server/lilka/tools/outbound/bootstrap/tool-bootstrap.service';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { ModelPreferenceSeed } from '@/server/lilka/user-settings/outbound/seed/model-preference.seed';
import { GlobalModule } from '@/server/shared/modules/global.module';

const REGISTRY_URL = 'https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json';

const MOCK_REGISTRY = {
  version: '1.0.0-test',
  agents: [
    {
      id: 'codex-acp',
      name: 'Codex',
      version: '1.1.9',
      description: 'Codex ACP integration test agent',
      distribution: {
        npx: {
          package: '@agentclientprotocol/codex-acp@1.1.9',
        },
      },
    },
  ],
};

const mockDiscoveryResult = {
  ok: true,
  configOptions: [
    {
      id: 'model',
      name: 'Model',
      type: 'select' as const,
      options: [{ value: 'default', name: 'Default' }],
    },
  ],
  modes: {
    currentModeId: 'default',
    availableModes: [{ id: 'default', name: 'Default' }],
  },
};

@Injectable()
class NoOpSeed {
  async onApplicationBootstrap() {}
}

async function createAcpsTestApp() {
  const entitiesPath = path.join(__dirname, '../../../../../src/**/*.entity{.ts,.js}');

  const builder = Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({
        type: 'sqlite',
        database: ':memory:',
        entities: [entitiesPath],
        synchronize: true,
        autoLoadEntities: true,
      }),
      GlobalModule,
      LoggerModule.forRoot({
        pinoHttp: { transport: { target: 'pino-pretty', options: { singleLine: true } } },
      }),
      AcpsModule,
    ],
  });

  builder.overrideProvider(AcpStreamAdapter).useValue({
    discoverOptions: async () => mockDiscoveryResult,
    generateStream: async function* () {
      yield { type: 'text-delta', text: '' };
      return { text: '', streamParts: [] };
    },
  });

  try {
    builder.overrideProvider(ProvidersSeed).useClass(NoOpSeed);
  } catch {}
  try {
    builder.overrideProvider(ModelPreferenceSeed).useClass(NoOpSeed);
  } catch {}
  try {
    builder.overrideProvider(ToolBootstrapService).useClass(NoOpSeed);
  } catch {}
  try {
    builder.overrideProvider(WorkspaceToolsPermissionsSeed).useClass(NoOpSeed);
  } catch {}

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication(new FastifyAdapter());
  await app.init();
  return { app, moduleRef };
}

function mockRegistryFetch() {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url === REGISTRY_URL) {
      return new Response(JSON.stringify(MOCK_REGISTRY), { status: 200 });
    }
    return originalFetch(input);
  }) as typeof fetch;
  return () => {
    globalThis.fetch = originalFetch;
  };
}

let app: INestApplication;
let restoreFetch: () => void;
let queryAcpRegistry: QueryAcpRegistryUseCase;
let createAcpProvider: CreateAcpProviderUseCase;
let testAcpProvider: TestAcpProviderUseCase;
let installFromRegistry: InstallFromRegistryUseCase;

beforeAll(async () => {
  restoreFetch = mockRegistryFetch();
  ({ app } = await createAcpsTestApp());
  queryAcpRegistry = app.get(QueryAcpRegistryUseCase);
  createAcpProvider = app.get(CreateAcpProviderUseCase);
  testAcpProvider = app.get(TestAcpProviderUseCase);
  installFromRegistry = app.get(InstallFromRegistryUseCase);
});

afterAll(async () => {
  await app.close();
  restoreFetch();
});

describe('AcpsModule integration', () => {
  it('blocks each agent reference and Harness mapping, and rolls back a failed deletion callback', async () => {
    const source = app.get(DataSource);
    const repo = app.get(AcpProviderRepository);
    const remove = app.get(DeleteAcpProviderUseCase);
    const provider = await createAcpProvider.execute({ name: 'Guard ACP191', command: 'node', envData: { OWNED: 'preserved' } });
    for (const references of [
      { acpProvider: { id: provider.id } },
      { fallbackAcpProviderIds: [provider.id] },
      { executionSequence: [{ type: 'acp' as const, id: provider.id }] },
    ]) {
      const agent = await source.getRepository(AgentEntity).save({ name: 'ACP guard reference', description: 'Owned fixture', ...references });
      await expect(remove.execute(provider.id)).rejects.toThrow('ACP ainda utilizado');
      expect((await repo.findById(provider.id)).envData).toEqual({ OWNED: 'preserved' });
      await source.getRepository(AgentEntity).delete(agent.id);
    }
    const mapping = await source
      .getRepository(ProjectSyncMappingEntity)
      .save({ projectId: crypto.randomUUID(), entityType: 'acp-provider', harnessRef: 'acp:guard', localId: provider.id });
    await expect(remove.execute(provider.id)).rejects.toThrow('Harness');
    await source.getRepository(ProjectSyncMappingEntity).delete(mapping.id);
    await expect(
      repo.delete(provider.id, async () => {
        throw new Error('injected filesystem stage failure');
      }),
    ).rejects.toThrow('injected filesystem stage failure');
    expect((await repo.findById(provider.id)).envData).toEqual({ OWNED: 'preserved' });
    await remove.execute(provider.id);
    await expect(repo.findById(provider.id)).rejects.toThrow('not found');
  });

  it('preserves a registry installation still used by another configuration', async () => {
    const repo = app.get(AcpProviderRepository);
    const first = await createAcpProvider.execute({ name: 'Shared ACP A', command: 'node', registryId: 'owned-shared-install191' });
    const second = await createAcpProvider.execute({ name: 'Shared ACP B', command: 'node', registryId: 'owned-shared-install191' });
    await repo.delete(first.id, async (_provider, commit, removeInstall) => {
      expect(removeInstall).toBe(false);
      return commit();
    });
    expect((await repo.findById(second.id)).id).toBe(second.id);
    await repo.delete(second.id, async (_provider, commit, removeInstall) => {
      expect(removeInstall).toBe(true);
      return commit();
    });
  });

  it('rejects invalid names, commands and registry paths before persistence', async () => {
    const update = app.get(UpdateAcpProviderUseCase);
    const repo = app.get(AcpProviderRepository);
    for (const input of [
      { name: '  ', command: 'node' },
      { name: 'ACP', command: '  ' },
      { name: 'ACP', command: 'node', registryId: '../outside' },
    ]) {
      expect(CreateAcpProviderSchema.safeParse(input).success).toBe(false);
      await expect(createAcpProvider.execute(input)).rejects.toThrow();
    }
    const provider = await createAcpProvider.execute({ name: '  Valid ACP  ', command: ' node ' });
    expect(provider.name).toBe('Valid ACP');
    expect(provider.command).toBe('node');
    await expect(update.execute(provider.id, { name: '  ' })).rejects.toThrow('vazios');
    await expect(update.execute(provider.id, { registryId: '../outside' })).rejects.toThrow('inválido');
    expect((await repo.findById(provider.id)).name).toBe('Valid ACP');
    await app.get(DeleteAcpProviderUseCase).execute(provider.id);
  });

  it('queryAcpRegistry returns version and catalog with installed markers', async () => {
    const installed = await createAcpProvider.execute({
      name: 'Kiro Local',
      command: 'kiro-cli',
      args: ['acp'],
      registryId: 'kiro-cli',
      installedVersion: 'latest',
    });

    const catalog = await queryAcpRegistry.execute();

    expect(catalog.version).toBe('1.0.0-test');
    expect(catalog.agents.some((agent) => agent.id === 'kiro-cli' && agent.featured)).toBe(true);
    expect(catalog.agents.some((agent) => agent.id === 'codex-acp' && agent.distributionType === 'npx')).toBe(true);
    expect(catalog.agents.find((agent) => agent.id === 'kiro-cli')?.installedProviderId).toBe(installed.id);
    expect(catalog.agents.find((agent) => agent.id === 'codex-acp')?.installedProviderId).toBeUndefined();
  });

  it('createAcpProvider and testAcpProvider persist handshake status', async () => {
    const provider = await createAcpProvider.execute({
      name: 'Manual Provider',
      command: 'npx',
      args: ['-y', 'test-acp-agent'],
    });

    expect(provider.id).toBeDefined();
    expect(provider.lastTestStatus).toBeNull();

    const result = await testAcpProvider.execute(provider.id);

    expect(result.ok).toBe(true);
    expect(result.configOptions).toHaveLength(1);
    expect(result.provider.lastTestStatus).toBe('ok');
    expect(result.provider.lastTestError).toBeNull();
    expect(result.provider.lastTestedAt).toBeDefined();
  });

  it('installFromRegistry creates npx provider from registry and runs handshake', async () => {
    const provider = await installFromRegistry.execute('codex-acp');

    expect(provider.name).toBe('Codex');
    expect(provider.command).toBe('npx');
    expect(provider.args).toEqual(['-y', '@agentclientprotocol/codex-acp@1.1.9']);
    expect(provider.registryId).toBe('codex-acp');
    expect(provider.installedVersion).toBe('1.1.9');
    expect(provider.lastTestStatus).toBe('ok');
    expect(provider.lastTestError).toBeNull();
  });
});
