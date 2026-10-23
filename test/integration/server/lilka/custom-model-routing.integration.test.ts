import 'reflect-metadata';
import { expect, test } from 'bun:test';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentRepositoryAdapter } from '@/server/lilka/agents/outbound/adapters/agent.repository.adapter';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { CustomModelService } from '@/server/lilka/models/domain/services/custom-model.service';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ProvidersRepositoryAdapter } from '@/server/lilka/providers/outbound/adapters/providers.repository.adapter';
import { LilkaFreeSeed } from '@/server/lilka/providers/outbound/seed/lilka-free.seed';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { createLilkaSqliteDataSource } from '../../../shared/lilka-sqlite-test-db';

test('custom routes persist, expand model key identities and ACP order, and preserve the Free facade on edit', async () => {
  const db = await createLilkaSqliteDataSource().initialize();
  try {
    const providers = db.getRepository(ProviderEntity);
    const provider = await providers.save(
      providers.create({
        name: 'openai',
        baseUrl: 'https://synthetic.invalid',
        apiKey: 'default',
        credentials: [
          {
            id: '00000000-0000-4000-8000-000000000001',
            name: 'Work',
            apiKey: 'work',
          },
        ],
      }),
    );
    const models = db.getRepository(ModelEntity);
    const concrete = await models.save(models.create({ provider, name: 'synthetic-model' }));
    const acps = db.getRepository(AcpProviderEntity);
    const acp = await acps.save(acps.create({ name: 'Synthetic ACP', command: 'synthetic' }));
    const service = new CustomModelService(db);
    const sequence = [
      {
        type: 'model' as const,
        id: concrete.id,
        credentialId: provider.credentials![0].id as typeof concrete.id,
      },
      { type: 'model' as const, id: concrete.id },
      { type: 'acp' as const, id: acp.id },
    ];
    const custom = await service.save({
      name: 'My route',
      executionSequence: sequence,
    });
    expect(await service.sequence(custom.id)).toEqual(sequence);
    const agentRepo = db.getRepository(AgentEntity);
    const agent = await agentRepo.save(
      agentRepo.create({
        name: 'Synthetic agent',
        executionSequence: [{ type: 'model', id: custom.id }],
      }),
    );
    const logger = { info() {}, warn() {}, debug() {}, error() {} };
    const repository = new AgentRepositoryAdapter(agentRepo, db.getRepository(ToolCallPermissionEntity), models, acps, logger as any);
    const hydrated = await repository.findAgentById(agent.id);
    expect(hydrated.model).toBeNull();
    expect(hydrated.resolvedExecutionSequence?.map((entry) => entry.type)).toEqual(['model', 'model', 'acp']);
    expect(hydrated.resolvedExecutionSequence?.slice(0, 2).map((entry) => entry.entity.provider.apiKey)).toEqual(['work', 'default']);
    expect(
      (
        await models.findOneOrFail({
          where: { id: concrete.id },
          relations: ['provider'],
        })
      ).provider.apiKey,
    ).toBe('default');
    await expect(
      service.save({
        name: 'Nested',
        executionSequence: [{ type: 'model', id: custom.id }],
      }),
    ).rejects.toThrow();
    const freeProvider = await providers.save(providers.create({ name: 'lilka-free', baseUrl: '' }));
    const free = await models.save(models.create({ name: 'Lilka Free', provider: freeProvider }));
    const edited = await service.save({
      id: free.id,
      name: 'Rename ignored',
      executionSequence: sequence,
    });
    expect(edited.name).toBe('Lilka Free');
    expect(edited.provider.id).toBe(freeProvider.id);
    expect(await service.sequence(free.id)).toEqual(sequence);
    const rebootSeed = new LilkaFreeSeed(db);
    const reseeded = await rebootSeed.seed();
    expect(reseeded.model.id).toBe(free.id);
    expect(reseeded.model.provider.name).toBe('custom-models');
    expect(await providers.findOneBy({ name: 'lilka-free' })).toBeNull();
    expect((await rebootSeed.seed()).model.id).toBe(free.id);
    expect(await service.sequence(free.id)).toEqual(sequence);
    const providerRepository = new ProvidersRepositoryAdapter(logger as any, providers);
    await expect(providerRepository.update(provider.id, { credentials: [] })).rejects.toThrow('chave utilizada');
    expect((await providers.findOneByOrFail({ id: provider.id })).credentials?.length).toBe(1);
  } finally {
    await db.destroy();
  }
}, 30000);
