import { expect, test } from 'bun:test';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CognitivePolicySchema } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import { ConversationGenerationRunEntity } from '@/server/lilka/messages/domain/entities/conversation-generation-run.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ActivityMessageService } from '@/server/lilka/system-behaviors/application/services/activity-message.service';

const configuredEngine = { kind: 'model', id: '11111111-1111-4111-8111-111111111111' } as const;
const globalModelId = '22222222-2222-4222-8222-222222222222';

function fixture(policy: ReturnType<typeof CognitivePolicySchema.parse> | null, executorKind: 'model' | 'acp' = 'model') {
  let modelCalls = 0;
  let acpCalls = 0;
  let behaviorReads = 0;
  const agent = { id: 'agent', executionStrategy: 'system_2_only', cognitivePolicy: policy };
  const run = { status: 'running', agentId: agent.id, conversationId: 'conversation', conversation: { projectId: 'project' } };
  const repositories = new Map<unknown, unknown>([
    [AgentEntity, { findOneBy: async () => agent, findOne: async () => agent }],
    [ConversationGenerationRunEntity, { findOne: async () => run, findOneBy: async () => run }],
    [MessageEntity, { findOne: async () => ({ streamParts: [{ type: 'tool-call', toolName: 'read_file' }] }) }],
    [ModelEntity, { findOne: async () => ({ id: globalModelId, name: 'global-background-model', provider: { name: 'lmstudio' } }) }],
  ]);
  const service = new ActivityMessageService(
    { getRepository: (entity: unknown) => repositories.get(entity) } as never,
    {
      resolve: async () => {
        behaviorReads++;
        return { enabled: true, mode: 'agent', prompts: { executorKind, modelId: globalModelId, agentId: 'background-agent' } };
      },
    } as never,
    {
      getModelInstanceAsync: async () => {
        modelCalls++;
        throw new Error('Inference must not escape the persisted explicit policy');
      },
    } as never,
    {
      generateStream: async function* () {
        acpCalls++;
        yield { type: 'text-delta', text: 'Activity summary' };
      },
    } as never,
  );
  return { service, calls: () => ({ modelCalls, acpCalls, behaviorReads }) };
}

for (const controller of ['generative', 'closed'] as const) {
  for (const executorKind of ['model', 'acp'] as const) {
    test(`outside execution ALS, ${controller} policy cannot start a global ${executorKind} activity generator or summary (CRU-04/27)`, async () => {
      const policy = CognitivePolicySchema.parse({
        version: 1,
        controller,
        routes: { loop: { engines: [configuredEngine] }, generation: { engines: [configuredEngine] }, memory_write: { engines: [configuredEngine] } },
      });
      const { service, calls } = fixture(policy, executorKind);
      expect(await service.generate('run')).toEqual({ text: null, runId: 'run' });
      expect(await service.summarizeCompleted({ runId: 'run', conversationId: 'conversation', projectId: 'project', finalText: 'Done' })).toBeNull();
      expect(calls()).toEqual({ modelCalls: 0, acpCalls: 0, behaviorReads: 0 });
    });
  }
}

test('null policy retains configured legacy background execution (CRU-01/27)', async () => {
  const { service, calls } = fixture(null, 'acp');
  expect(await service.generate('legacy-run')).toEqual({ text: 'Activity summary', runId: 'legacy-run' });
  expect(await service.summarizeCompleted({ runId: 'legacy-run', conversationId: 'conversation', projectId: 'project' })).toBe('Activity summary');
  expect(calls()).toEqual({ modelCalls: 0, acpCalls: 2, behaviorReads: 2 });
});
