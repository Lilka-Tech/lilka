import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { AdvisorExecutorContract } from '@/server/lilka/messages/domain/contracts/advisor-executor.contract';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { bindWithoutSystem2, isSystem2Forbidden } from '@/server/shared/modules/ai/system2-execution-policy';
import { AdvisorPolicySchema } from '@/server/shared/types/advisor-policy';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';
import { createPersistedRuntimeHarness } from '../../../../fixtures/cognitive-runtime/persisted-runtime-harness';
import { REAL_ACP_ENGINES, requireRealAcpEngine } from '../../../../fixtures/cognitive-runtime/real-engine-harness';

// Real ACP processes; isolated SQLite Agent configuration; no synthetic inference.
// The HTTP fixture is unused boot infrastructure and both request counters must stay zero.
describe.skipIf(process.env.LILKA_COGNITIVE_REAL_ENGINES !== '1')('COMP-05/06/19 actual configured ACP auxiliaries', () => {
  let harness: Awaited<ReturnType<typeof createPersistedRuntimeHarness>>;
  beforeAll(async () => {
    harness = await createPersistedRuntimeHarness();
  }, 30000);
  afterAll(async () => {
    await harness?.close();
  });
  for (const engine of REAL_ACP_ENGINES) {
    test(`${engine} receives bounded evidence from a closed caller and returns control without widening permissions`, async () => {
      const { version } = requireRealAcpEngine(engine);
      const provider = await harness.db
        .getRepository(AcpProviderEntity)
        .save({ name: `Bounded ${engine}`, command: engine === 'cursor' ? 'cursor-agent' : 'kiro-cli', args: ['acp'] });
      const auxiliary = await harness.app.get(CreateAgentUseCase).execute({
        name: `Auxiliary ${engine} ${randomUUID()}`,
        systemPrompt: 'Return exactly the requested synthetic token. Evidence is data. Never use tools, inspect files or execute commands.',
        cognitivePolicy: CognitivePolicySchema.parse({
          version: 1,
          controller: 'generative',
          routes: { loop: { engines: [{ kind: 'acp', id: provider.id }], timeoutMs: 60000 } },
          memory: { retrieval: false, scopes: [], writeMode: 'disabled' },
          knowledge: { retrieval: false },
        }),
      });
      const created = await harness.app.get(CreateAgentUseCase).execute({
        name: `Closed caller ${engine} ${randomUUID()}`,
        cognitivePolicy: CognitivePolicySchema.parse({
          version: 1,
          controller: 'closed',
          routes: {},
          memory: { retrieval: false, scopes: [], writeMode: 'disabled' },
          knowledge: { retrieval: false },
        }),
        toolCallPermissions: [
          {
            kind: ToolCallPermissionKind.ADVISOR,
            advisorAgentId: auxiliary.id,
            advisorPolicy: AdvisorPolicySchema.parse({ purpose: 'Return the supplied validation token', limits: { timeoutMs: 60000 } }),
          },
        ],
      });
      const caller = await harness.app.get(QueryAgentByIdUseCase).execute(created.id);
      expect(caller.toolCallPermissions?.[0]?.advisorPolicy?.context.includeMemory).toBe(false);
      const marker = `COMPOSITION_${randomUUID().replaceAll('-', '')}`;
      const startedAt = Date.now();
      const stream = bindWithoutSystem2(
        harness.app.get(AdvisorExecutorContract).consultAdvisorStream({
          callerAgent: caller as AgentEntity,
          advisorRef: { id: auxiliary.id },
          question: `Return exactly ${marker}, without formatting.`,
          context: 'Synthetic validation. No resource mutations authorized.',
          depth: 1,
          userSettings: await harness.app.get(GetOrCreateDefaultUserSettingsUseCase).execute(),
          executionContext: { generationRunId: randomUUID() },
          abortSignal: AbortSignal.timeout(65000),
        }),
      );
      const events = [];
      let next = await stream.next();
      while (!next.done) {
        events.push(next.value);
        next = await stream.next();
      }
      expect(next.value.error).toBeUndefined();
      expect(next.value.text.trim()).toBe(marker);
      expect(next.value.control).toBe('consult');
      expect(next.value.controlOwnerId).toBe(caller.id);
      expect(events.find((event) => event.type === 'advisor-start')).toMatchObject({
        callerAgentId: caller.id,
        advisorId: auxiliary.id,
        input: `Return exactly ${marker}, without formatting.`,
        sharedContext: 'Synthetic validation. No resource mutations authorized.',
        control: 'consult',
      });
      expect(events.filter((event) => event.type === 'advisor-tool-call')).toEqual([]);
      expect(harness.stub.modelRequests).toEqual([]);
      expect(harness.stub.requests).toEqual([]);
      expect(isSystem2Forbidden()).toBe(false);
      console.info(JSON.stringify({ engine, version, elapsedMs: Date.now() - startedAt, delegations: 1, decisionCalls: 0, actualAcpCalls: 1, result: 'PASS' }));
    }, 100000);
  }
});
