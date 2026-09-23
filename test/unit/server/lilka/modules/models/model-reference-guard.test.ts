import { expect, test } from 'bun:test';
import type { EntityManager } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { referencedModelIds } from '@/server/lilka/models/outbound/adapters/model-reference-guard';

test('catalog cleanup retains every model in the ordered Engine plan', async () => {
  const manager = {
    connection: { entityMetadatas: [], hasMetadata: (entity: unknown) => entity === AgentEntity },
    getRepository: () => ({
      find: async () => [
        {
          executionSequence: [
            { type: 'model', id: 'primary' },
            { type: 'model', id: 'fallback' },
          ],
        },
        { executionSequence: [{ type: 'acp', id: 'acp' }] },
      ],
    }),
  } as unknown as EntityManager;
  expect(await referencedModelIds(manager, ['primary', 'fallback', 'unused'], false)).toEqual(new Set(['primary', 'fallback']));
});
