import { expect, test } from 'bun:test';
import type { EntityManager } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { referencedModelIds } from '@/server/lilka/models/outbound/adapters/model-reference-guard';

test('CRU-08 catalog cleanup retains models used only by cognitive fallback routes or denied references', async () => {
  const manager = {
    connection: { entityMetadatas: [], hasMetadata: (entity: unknown) => entity === AgentEntity },
    getRepository: () => ({
      find: async () => [
        {
          cognitivePolicy: {
            routes: {
              generation: {
                engines: [
                  { kind: 'model', id: 'primary' },
                  { kind: 'model', id: 'fallback' },
                  { kind: 'decision', id: 'decision' },
                ],
              },
            },
            deniedEngines: [{ kind: 'model', id: 'denied' }],
          },
        },
        { cognitivePolicy: null },
      ],
    }),
  } as unknown as EntityManager;
  expect(await referencedModelIds(manager, ['primary', 'fallback', 'denied', 'decision', 'unused'], false)).toEqual(new Set(['primary', 'fallback', 'denied']));
});
