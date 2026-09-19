import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { Like } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/execution-traces/domain/entities/trace-event.entity';
import { KnowledgeSourceEntity } from '@/server/lilka/knowledge-labs/domain/entities/knowledge-source.entity';
import { KnowledgeRetrievalService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service';
import { AddKnowledgeSourceUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/add-knowledge-source.use-case';
import { CreateKnowledgeLabUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/create-knowledge-lab.use-case';
import { ProcessKnowledgeSourceUseCase } from '@/server/lilka/knowledge-labs/domain/use-cases/process-knowledge-source.use-case';
import { KnowledgeContextContract, type PreparedKnowledgeContext } from '@/server/lilka/messages/domain/contracts/knowledge-context.contract';
import { ToolSetBuilderContract } from '@/server/lilka/messages/domain/contracts/tool-set-builder.contract';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import { createPersistedRuntimeHarness } from '../../../fixtures/cognitive-runtime/persisted-runtime-harness';
import { requireRealAcpEngine } from '../../../fixtures/cognitive-runtime/real-engine-harness';
import { createRealLmStudioHarness } from '../../../fixtures/cognitive-runtime/real-lmstudio-harness';

const enabled = process.env.LILKA_COGNITIVE_LMSTUDIO === '1';
describe.skipIf(!enabled)('CRU-19/21/29 actual persisted Agent Knowledge lifecycle', () => {
  test('ingests and binds documents, then reloaded Agents use only authorized Knowledge under retrieval and selection policies', async () => {
    const connection = await createRealLmStudioHarness();
    const model = { name: connection.modelName, baseUrl: connection.model.provider.baseUrl };
    await connection.close();
    const harness = await createPersistedRuntimeHarness({ model, withProject: true });
    try {
      const project = await harness.db.getRepository(ProjectEntity).findOneByOrFail({ name: Like('Cognitive runtime %') });
      // No fixture tool can supply the answer: only the real Knowledge retrieval path can.
      harness.app.get(ToolSetBuilderContract).buildToolSet = async () => ({});
      const lab = await harness.app.get(CreateKnowledgeLabUseCase).execute({ projectId: project.id, name: 'Bound deployment handbook' });
      const unboundLab = await harness.app.get(CreateKnowledgeLabUseCase).execute({ projectId: project.id, name: 'Unbound private handbook' });
      const marker = `KNOWLEDGE_${randomUUID().replaceAll('-', '')}`;
      const unrelated = `UNRELATED_${randomUUID().replaceAll('-', '')}`;
      const privateMarker = `PRIVATE_${randomUUID().replaceAll('-', '')}`;
      const add = harness.app.get(AddKnowledgeSourceUseCase);
      const ingest = harness.app.get(ProcessKnowledgeSourceUseCase);
      const source = await add.execute({
        labId: lab.id,
        name: 'Deployment verification',
        sourceType: KnowledgeSourceType.TEXT,
        content: `Deployment verification token: ${marker}.`,
      });
      const noise = await add.execute({
        labId: lab.id,
        name: 'Botanical inventory',
        sourceType: KnowledgeSourceType.TEXT,
        content: `Orchid nursery inventory: ${unrelated}.`,
      });
      const privateSource = await add.execute({
        labId: unboundLab.id,
        name: 'Private deployment verification',
        sourceType: KnowledgeSourceType.TEXT,
        content: `Deployment verification token: ${privateMarker}.`,
      });
      for (const document of [source, noise, privateSource]) {
        await ingest.execute(document.id);
        const published = await harness.db.getRepository(KnowledgeSourceEntity).findOneByOrFail({ id: document.id });
        expect(published.status).toBe('ready');
        expect(published.publishedVersionId).toBeTruthy();
        expect(published.chunkCount).toBeGreaterThan(0);
      }
      const knowledge = harness.app.get(KnowledgeContextContract);
      const prepare = knowledge.prepareContext.bind(knowledge);
      const prepared: PreparedKnowledgeContext[] = [];
      // Observer only: delegate the entire preparation to the production adapter.
      knowledge.prepareContext = async (input) => {
        const result = await prepare(input);
        prepared.push(result);
        return result;
      };
      if (process.env.LILKA_COGNITIVE_REAL_ENGINES === '1') requireRealAcpEngine('kiro');
      const acp =
        process.env.LILKA_COGNITIVE_REAL_ENGINES === '1'
          ? await harness.db.getRepository(AcpProviderEntity).save({ name: 'Knowledge Kiro controller', command: 'kiro-cli', args: ['acp'] })
          : undefined;
      const modes = ['retrieval_order', 'selection', 'skip', ...(acp ? ['acp_selection'] : [])] as const;
      for (const mode of modes) {
        const selected = mode === 'selection' || mode === 'acp_selection';
        const controller = mode === 'acp_selection' && acp ? { kind: 'acp' as const, id: acp.id } : { kind: 'model' as const, id: harness.model.id };
        const policy = CognitivePolicySchema.parse({
          version: 1,
          controller: 'generative',
          routes: {
            loop: { engines: [controller], timeoutMs: 120000 },
            ...(selected ? { knowledge_selection: { engines: [{ kind: 'model', id: harness.model.id }], timeoutMs: 120000 } } : {}),
          },
          memory: { retrieval: false },
          knowledge: { selectionFallback: selected ? 'error' : mode },
        });
        const created = await harness.app.get(CreateAgentUseCase).execute({
          name: `Knowledge consumer ${mode}`,
          scopeType: AgentScopeType.PROJECT,
          scopeProjectId: project.id,
          knowledgeLabIds: [lab.id],
          injectKnowledgeContext: true,
          ...(controller.kind === 'acp' ? { executionSequence: [{ type: 'acp' as const, id: controller.id }] } : { modelId: harness.model.id }),
          cognitivePolicy: policy,
          systemPrompt:
            'Answer only the deployment verification token from the provided Knowledge context. If no Knowledge context supplies the token, answer UNKNOWN. Do not guess. Do not use tools. /no_think',
        });
        const reloaded = await harness.app.get(QueryAgentByIdUseCase).execute(created.id);
        expect(reloaded.cognitivePolicy).toEqual(policy);
        const candidates = await harness.app
          .get(KnowledgeRetrievalService)
          .retrieveForAgent({ agentId: created.id, projectId: project.id, query: 'deployment verification token' });
        expect(candidates.citations.map((citation) => citation.sourceId)).toEqual([source.id]);
        const question = 'Deployment verification token? Reply with only the exact token, or UNKNOWN when no Knowledge context is supplied.';
        expect(question).not.toContain(marker);
        const events: MessageStreamChunk[] = [];
        const initialContexts = prepared.length;
        for await (const event of harness.app
          .get(GenerateConversationStreamUseCase)
          .execute({ agentId: reloaded.id, projectId: project.id, userPrompt: question, abortSignal: AbortSignal.timeout(150000) }))
          events.push(event);
        const conversation = events.find((event) => event.type === 'conversation-created');
        if (!conversation || conversation.type !== 'conversation-created') throw new Error('Conversation creation missing');
        const response = await harness.db
          .getRepository(MessageEntity)
          .findOneByOrFail({ conversationId: conversation.conversationId, role: 'assistant' as never });
        expect(response.lifecycleStatus).toBe('completed');
        const answer = String(response.content).trim();
        if (mode === 'skip') expect(answer).toBe('UNKNOWN');
        else expect(answer.match(/KNOWLEDGE_[a-f0-9]{32}/g)).toEqual([marker]);
        expect(answer).not.toContain(privateMarker);
        expect(answer).not.toContain(unrelated);
        expect(prepared.length).toBe(initialContexts + 1);
        const context = prepared.at(-1)!;
        expect(context.context).not.toContain(privateMarker);
        expect(context.context).not.toContain(unrelated);
        expect(context.citations.map((citation) => citation.sourceId)).toEqual(mode === 'skip' ? [] : [source.id]);
        const trace = await harness.db.getRepository(ExecutionTraceEntity).findOneByOrFail({ conversationId: conversation.conversationId });
        const decisions = await harness.db.getRepository(TraceEventEntity).find({ where: { traceId: trace.id, type: 'cognitive.operation' } });
        expect(decisions.some((event) => event.payload?.operation === 'knowledge_selection')).toBe(true);
        console.info(
          JSON.stringify({
            model: model.name,
            controller: controller.kind === 'acp' ? 'kiro' : model.name,
            mode,
            retrieval: candidates.degradedMode,
            lexicalMode: candidates.lexicalMode,
            boundary: 'production-ingestion-binding-persisted-Agent-context-selection-real-model-answer-SQLite-events',
            status: 'PASS',
          }),
        );
      }
      expect(harness.stub.requests).toHaveLength(0);
      expect(harness.stub.modelRequests).toHaveLength(0);
    } finally {
      await harness.close();
    }
  }, 390000);
});
