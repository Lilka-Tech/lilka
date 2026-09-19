import { expect, test } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CognitiveRuntimeTurnCoordinator } from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import { DecisionCandidateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/decision-candidate-builder.service';
import { DecisionOrchestratorService } from '@/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service';
import { RuntimeStateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/runtime-state-builder.service';
import type { DecisionRequest } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { KnowledgeRetrievalService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service';
import { renderMemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { CognitiveContextSelectionService } from '@/server/lilka/messages/outbound/adapters/cognitive-context-selection.service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';

const engine = { kind: 'decision', id: '00000000-0000-4000-8000-000000000001' };
function fixture(route: object | undefined = { engines: [engine] }, select = 'keep') {
  const events: Array<{ payload: Record<string, unknown> }> = [];
  const requests: DecisionRequest[] = [];
  const telemetry = new DecisionTelemetryService({
    appendExecutionEvent: async (_id: string, event: (typeof events)[number]) => {
      events.push(event);
    },
  } as never);
  const registry = {
    resolveEngine: async () => ({
      ref: engine,
      backend: 'fixture',
      capabilities: ['selection'],
      supportsSpeculativeFanOut: true,
      adapter: {
        supportsSpeculativeFanOut: () => true,
        decide: async (request: DecisionRequest) => {
          requests.push(request);
          return {
            domain: request.domain,
            backend: 'fixture',
            durationMs: 0,
            selections: request.space.questions.map((question) => ({
              questionId: question.id,
              candidateId: question.options[0].id.includes(select) ? question.options[0].id : 'IGNORE',
              label: '',
            })),
          };
        },
      },
    }),
  };
  const coordinator = new CognitiveRuntimeTurnCoordinator(
    new DecisionOrchestratorService(new RuntimeStateBuilderService(), new DecisionCandidateBuilderService(), registry as never, telemetry, {
      warn() {},
    } as never),
    telemetry,
  );
  const service = new CognitiveContextSelectionService(coordinator, telemetry);
  const agent = {
    id: 'a',
    cognitivePolicy: CognitivePolicySchema.parse({ version: 1, controller: 'generative', routes: route ? { context_selection: route } : {} }),
  } as AgentEntity;
  const memoryContext = {
    userMemory: {
      scopeType: MemoryScopeType.USER,
      scopeId: 'u',
      entries: [
        { id: 'keep-memory', title: 'Approved', content: 'APPROVED_MEMORY' },
        { id: 'discard-memory', title: 'Obsolete', content: 'OBSOLETE_MEMORY' },
      ],
    },
  };
  const retrieval = new KnowledgeRetrievalService(null as never, null as never, null as never, null as never);
  const knowledge = retrieval.prepareContext(
    {
      citations: [
        {
          chunkId: 'keep-knowledge',
          sourceId: 'source',
          sourceVersionId: 'version',
          sourceTitle: 'Policy',
          content: 'APPROVED_KNOWLEDGE',
          location: null,
          score: 1,
        },
        {
          chunkId: 'discard-knowledge',
          sourceId: 'source',
          sourceVersionId: 'version',
          sourceTitle: 'Obsolete',
          content: 'OBSOLETE_KNOWLEDGE',
          location: null,
          score: 0.1,
        },
      ],
    } as never,
    12_000,
    true,
  );
  return { service, requests, events, input: { agent, memoryContext, knowledge, query: 'approved facts', traceId: 'trace' } };
}

test('combined context route uses only its configured engine and filters optional fragments before the Agent prompt (CRU-12/17/19)', async () => {
  const f = fixture();
  const result = await f.service.select(f.input);
  expect(renderMemoryContextBundle(result.memoryContext)).toContain('APPROVED_MEMORY');
  expect(renderMemoryContextBundle(result.memoryContext)).not.toContain('OBSOLETE_MEMORY');
  expect(result.knowledge.context).toContain('APPROVED_KNOWLEDGE');
  expect(result.knowledge.context).not.toContain('OBSOLETE_KNOWLEDGE');
  expect(result.knowledge.citations.map((citation) => citation.chunkId)).toEqual(['keep-knowledge']);
  expect(f.requests).toHaveLength(1);
  expect(f.requests[0]?.state.availableTools).toEqual([]);
  expect(f.events.filter((event) => event.payload.outcome === 'requested').map((event) => event.payload.operation)).toEqual(['context_selection']);
});
test('missing combined context route preserves the selected contexts without invoking an engine', async () => {
  const f = fixture(undefined);
  delete f.input.agent.cognitivePolicy!.routes.context_selection;
  const result = await f.service.select(f.input);
  expect(result.memoryContext).toBe(f.input.memoryContext);
  expect(result.knowledge).toBe(f.input.knowledge);
  expect(f.requests).toHaveLength(0);
});
test('empty context route errors and never silently retains optional context', async () => {
  const f = fixture({ engines: [] });
  await expect(f.service.select(f.input)).rejects.toMatchObject({ code: 'COGNITIVE_OPERATION_UNSUPPORTED', operation: 'context_selection' });
});
test('explicit skip on unavailable context selection discards optional context', async () => {
  const f = fixture({ engines: [], onUnsupported: 'skip' });
  const result = await f.service.select(f.input);
  expect(renderMemoryContextBundle(result.memoryContext)).toBe('');
  expect(result.knowledge.context).toBe('');
  expect(result.knowledge.citations).toEqual([]);
});
