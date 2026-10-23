import { diagnoseExecutor } from '@/server/lilka/messages/domain/services/executor-readiness';
import 'reflect-metadata';
import { expect, test } from 'bun:test';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentRepositoryAdapter } from '@/server/lilka/agents/outbound/adapters/agent.repository.adapter';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { CustomModelService } from '@/server/lilka/models/domain/services/custom-model.service';
import { referencedModelIds } from '@/server/lilka/models/outbound/adapters/model-reference-guard';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import type { CustomModelRouterConfig } from '@/server/shared/types/custom-model-router';
import { createLilkaSqliteDataSource } from '../../../shared/lilka-sqlite-test-db';

test('independent routers persist, preserve credential identities and hydrate as one engine with protected dependencies', async () => {
  const db = await createLilkaSqliteDataSource().initialize();
  try {
    const provider = await db.getRepository(ProviderEntity).save({
      name: 'openai',
      baseUrl: 'https://fixture.invalid',
      apiKey: 'fixture',
      credentials: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Explicit', apiKey: 'fixture-explicit' }],
    });
    const models = db.getRepository(ModelEntity);
    const a = await models.save({ provider, name: 'candidate', contextWindow: 8192, inputModalities: ['text', 'image'], supportsTools: true });
    const b = await models.save({ provider, name: 'other candidate', contextWindow: 4096, inputModalities: ['text'], supportsTools: false });
    const judge = await models.save({ provider, name: 'judge', interactionKind: 'choice' });
    const service = new CustomModelService(db);
    const config: CustomModelRouterConfig = {
      version: 1,
      candidates: [{ type: 'model', id: a.id, credentialId: provider.credentials![0].id as typeof a.id }],
      decisionModel: { type: 'model', id: judge.id },
      mode: 'select',
      criteria: 'Correção e clareza',
      timeoutMs: 1000,
      decisionTimeoutMs: 1000,
      maxOutputTokens: 1000,
    };
    const first = await service.save({ name: 'Router 1', routerConfig: config });
    const second = await service.save({ name: 'Router 2', routerConfig: { ...config, candidates: [{ type: 'model', id: b.id }] } });
    expect(first.id).not.toBe(second.id);
    expect(first.contextWindow).toBe(8192);
    expect(first.supportsTools).toBe(true);
    expect(first.inputModalities).toEqual(['text', 'image']);
    expect(second.contextWindow).toBe(4096);
    expect(second.supportsTools).toBe(false);
    expect((await models.findOneByOrFail({ id: first.id })).routerConfig).toEqual(config);
    expect((await models.findOneByOrFail({ id: second.id })).routerConfig?.candidates[0].id).toBe(b.id);
    expect(first.executionSequence).toBeNull();
    const agents = db.getRepository(AgentEntity);
    const agent = await agents.save({ name: 'Router agent', executionSequence: [{ type: 'model', id: first.id }] });
    const repository = new AgentRepositoryAdapter(agents, db.getRepository(ToolCallPermissionEntity), models, db.getRepository(AcpProviderEntity), {
      info() {},
      warn() {},
      error() {},
      debug() {},
    } as any);
    const hydrated = await repository.findAgentById(agent.id);
    expect(hydrated.resolvedExecutionSequence).toHaveLength(1);
    expect(hydrated.resolvedExecutionSequence![0].entity.routerConfig).toEqual(config);
    expect(hydrated.resolvedExecutionSequence![0].entity.routerParticipants).toHaveLength(2);
    expect(diagnoseExecutor(hydrated).status).toBe('configured');
    expect(await referencedModelIds(db.manager, [a.id, b.id, judge.id], false)).toEqual(new Set([a.id, b.id, judge.id]));
    await expect(service.save({ name: 'Nested', routerConfig: { ...config, candidates: [{ type: 'model', id: first.id }] } })).rejects.toThrow(
      'generativo concreto',
    );
    await expect(service.save({ name: 'Choice participant', routerConfig: { ...config, candidates: [{ type: 'model', id: judge.id }] } })).rejects.toThrow(
      'generativo concreto',
    );
    await expect(service.save({ name: 'ACP', routerConfig: { ...config, decisionModel: { type: 'acp', id: a.id } as any } })).rejects.toThrow();
    await expect(
      service.save({ name: 'Choice synthesis', routerConfig: { ...config, mode: 'synthesize', synthesisModel: { type: 'model', id: judge.id } } }),
    ).rejects.toThrow('generativo concreto');
    await expect(service.save({ name: 'Missing synthesis', routerConfig: { ...config, mode: 'auto' } })).rejects.toThrow('mesclar respostas');
    await expect(
      service.save({
        name: 'Missing credential',
        routerConfig: { ...config, candidates: [{ type: 'model', id: a.id, credentialId: '00000000-0000-4000-8000-000000000002' as typeof a.id }] },
      }),
    ).rejects.toThrow('não existe');
    await expect(service.save({ name: 'Both', routerConfig: config, executionSequence: [{ type: 'model', id: a.id }] })).rejects.toThrow('sequência ou router');
    const unsupportedProvider = await db.getRepository(ProviderEntity).save({ name: 'github-copilot-account', baseUrl: '' });
    const unsupported = await models.save({ name: 'Copilot', provider: unsupportedProvider });
    await expect(service.save({ name: 'Unsupported', routerConfig: { ...config, candidates: [{ type: 'model', id: unsupported.id }] } })).rejects.toThrow(
      'GitHub Copilot',
    );
    const synth = await service.save({
      id: first.id,
      name: 'Synth',
      routerConfig: { ...config, mode: 'synthesize', synthesisModel: { type: 'model', id: b.id } },
    });
    expect(synth.routerConfig?.mode).toBe('synthesize');
    expect(synth.contextWindow).toBe(4096);
    expect(synth.inputModalities).toEqual(['text']);
    await models
      .createQueryBuilder()
      .update()
      .set({ contextWindow: () => 'NULL', inputModalities: [] })
      .where('id = :id', { id: a.id })
      .execute();
    const unknown = await service.save({ id: first.id, name: 'Unknown metadata', routerConfig: config });
    expect(unknown.contextWindow).toBeUndefined();
    expect((await models.findOneByOrFail({ id: first.id })).contextWindow).toBeNull();
    expect(unknown.inputModalities).toEqual([]);
    const sequence = await service.save({ id: second.id, name: 'Sequence', executionSequence: [{ type: 'model', id: b.id }] });
    expect(sequence.routerConfig).toBeNull();
  } finally {
    await db.destroy();
  }
});
