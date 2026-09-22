import { expect, test } from 'bun:test';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { toAgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';

test('explicit policy and runtime configuration survive create, unrelated edits and DTO reload (S1OA-16/18)', async () => {
  const policy = CognitivePolicySchema.parse({
    version: 1,
    controller: 'closed',
    routes: { loop: { engines: [{ kind: 'decision', id: '11111111-1111-4111-8111-111111111111' }] } },
  });
  let stored: any;
  const repository = {
    findAllAgents: async () => [],
    findAgentById: async () => structuredClone(stored),
    createAgent: async (data: any) => (stored = { id: '22222222-2222-4222-8222-222222222222', ...structuredClone(data) }),
    updateAgent: async (_id: string, data: any) => (stored = { ...stored, ...structuredClone(data) }),
  };
  const logger = { info() {} } as any;
  const permissions = { assertSelectable: async () => undefined } as any;
  const created = await new CreateAgentUseCase(logger, repository as any, permissions).execute({
    name: 'Local closed',
    cognitivePolicy: policy,
    runtimeProfile: 'inherit',
    runtimeBehaviorOverrides: { 'tool-routing': { enabled: false } },
  } as any);
  expect(created.cognitivePolicy).toEqual(policy);
  const update = new UpdateAgentUseCase(logger, repository as any, permissions);
  await update.execute(created.id, { modelId: null, description: 'edited' });
  expect(toAgentResponse(await repository.findAgentById()).cognitivePolicy).toEqual(policy);
  expect(stored.runtimeProfile).toBe('inherit');
  expect(stored.runtimeBehaviorOverrides).toEqual({ 'tool-routing': { enabled: false } });
  const edited = CognitivePolicySchema.parse({ ...policy, toolFilter: { denied: ['write_file'] } });
  await update.execute(created.id, { cognitivePolicy: edited });
  expect(toAgentResponse(await repository.findAgentById()).cognitivePolicy).toEqual(edited);
});
