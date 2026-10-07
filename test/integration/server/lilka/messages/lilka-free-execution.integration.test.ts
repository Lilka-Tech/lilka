import { afterAll, beforeAll, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentContract } from '@/server/lilka/messages/domain/contracts/agent.contract';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { createTestApp, modules } from '../setup';

let app: any;
let db: DataSource;
beforeAll(async () => {
  ({ app } = await createTestApp([modules.messages, modules.providers]));
  db = app.get(DataSource);
}, 60_000);
afterAll(async () => {
  await app?.close();
});

it('boots the production message module and resolves a persisted Lilka Free agent without changing its catalog configuration', async () => {
  const free = await db.getRepository(ProviderEntity).findOneByOrFail({ name: ProviderName.LILKA_FREE });
  const facade = await db.getRepository(ModelEntity).findOneByOrFail({ provider: { id: free.id } });
  const api = await db.getRepository(ProviderEntity).save({ name: ProviderName.GROQ, apiKey: 'synthetic-test-key', baseUrl: 'http://127.0.0.1:9' });
  const realModel = await db.getRepository(ModelEntity).save({ name: 'synthetic-free-model', provider: api });
  const acp = await db
    .getRepository(AcpProviderEntity)
    .save({ name: 'Synthetic Kilo', command: 'synthetic-do-not-run', registryId: 'kilo', lastTestStatus: 'ok' });
  const stored = await db
    .getRepository(AgentEntity)
    .save({ name: 'Free test agent', model: facade, executionSequence: [{ type: 'model', id: facade.id }], acpOptions: { model: 'paid', mode: 'plan' } });
  const runtime = await app.get(AgentContract).queryAgentById(stored.id);
  expect(runtime.lilkaFreeRouting).toBe(true);
  expect(runtime.resolvedExecutionSequence.map((entry: any) => entry.id)).toEqual([realModel.id, acp.id]);
  expect(runtime.acpOptions).toBeNull();
  const reread = await db.getRepository(AgentEntity).findOneByOrFail({ id: stored.id });
  expect(reread.executionSequence).toEqual([{ type: 'model', id: facade.id }]);
  expect(reread.acpOptions).toEqual({ model: 'paid', mode: 'plan' });
});
