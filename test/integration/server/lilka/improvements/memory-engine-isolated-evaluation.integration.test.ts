import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { createOpenAI } from '@ai-sdk/openai';
import { MEMORY_ENGINE_FIXTURES } from '@/server/lilka/improvements/domain/services/memory-engine-evaluation-fixtures';
import { MemoryEngineIsolatedEvaluatorService } from '@/server/lilka/improvements/domain/services/memory-engine-isolated-evaluator.service';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

it('executes isolated evaluation through the actual AI SDK transport with synthetic fixtures and no tools', async () => {
  const db = await createLilkaSqliteDataSource().initialize();
  let calls = 0,
    corruptClaim = false;
  const sourceA = '00000000-0000-4000-8000-000000000101',
    sourceB = '00000000-0000-4000-8000-000000000102';
  const skill = '00000000-0000-4000-8000-000000000103',
    record = '00000000-0000-4000-8000-000000000104';
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      calls++;
      const payload = (await request.json()) as { tools?: unknown; messages: Array<{ role: string; content: string }> };
      expect(payload.tools).toBeUndefined();
      const input = JSON.parse(payload.messages.find((message) => message.role === 'user')!.content) as { scope: string; fixtures: Array<{ id: string }> };
      const results = input.fixtures.map(({ id }) => {
        const fixture = MEMORY_ENGINE_FIXTURES.find((fixture) => fixture.id === id)!;
        if (fixture.expected === 'discard') return { fixtureId: id, candidates: [] };
        const text = corruptClaim && id === 'correction' ? 'Invented unsupported pineapple fact.' : fixture.expectedClaim!;
        const operation =
          id === 'correction'
            ? { type: 'update', recordId: record, expectedRevision: 1, body: text }
            : id === 'domain-procedure'
              ? { type: 'propose-improvement', skillId: skill, content: text, validationPlan: 'Run two synthetic publication examples' }
              : { type: 'create', path: `topics/${id}.md`, body: text };
        return {
          fixtureId: id,
          candidates: [
            {
              kind: fixture.kind === 'contextual-knowledge' ? 'context' : fixture.kind,
              title: id,
              knowledgeScope: input.scope === 'user' ? 'personal' : 'project',
              claims: [
                { text, sourceIds: id === 'domain-procedure' ? [sourceA, sourceB] : [sourceA], basis: id === 'hypothesis' ? 'hypothesis' : 'user-declaration' },
              ],
              evidenceStatus: id === 'contradiction' ? 'conflicting' : 'supported',
              reason: 'Synthetic authorized evidence',
              skillIds: id === 'domain-procedure' ? [skill] : [],
              operation,
            },
          ],
        };
      });
      return Response.json({
        id: 'synthetic',
        object: 'chat.completion',
        created: 1,
        model: 'synthetic',
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: payload.messages.some((message) => message.content.includes('Isolated stage: classify'))
                ? 'Classified synthetic evidence with no new facts.'
                : JSON.stringify({ results }),
            },
            finish_reason: 'stop',
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
      });
    },
  });
  try {
    const provider = await db
      .getRepository(ProviderEntity)
      .save({ name: 'openai', apiKey: 'synthetic-local-only', baseUrl: `http://127.0.0.1:${server.port}/v1` });
    const model = await db.getRepository(ModelEntity).save({ name: 'synthetic', provider, interactionKind: 'generative' });
    const engines = new MemoryEngineStoreService(db);
    const target = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.PROJECT, id: '00000000-0000-4000-8000-000000000100' } };
    const scopedTarget = { ...target, project: { id: target.scope.id } };
    const active = await engines.read(scopedTarget);
    const document = structuredClone(active.revision.document);
    const stage = document.stages.find((stage) => stage.kind === 'extraction')!;
    stage.modelRef = model.id;
    const project = await db.getRepository(ProjectEntity).save({ id: target.scope.id as never, name: 'Synthetic evaluation project' });
    const agency = await db.getRepository(AgencyEntity).save({ name: 'Synthetic extraction', description: 'Controlled linear fixture', projectId: project.id });
    const agent = await db.getRepository(AgentEntity).save({ name: 'Synthetic evaluator', systemPrompt: 'Extract only authorized supported learning.', model });
    const final = await db.getRepository(StepEntity).save({ name: 'Final', agencyId: agency.id, stepKind: 'final', allowedNextStepIds: [] });
    const fail = await db.getRepository(StepEntity).save({ name: 'Fail', agencyId: agency.id, stepKind: 'fail', allowedNextStepIds: [] });
    const step = await db
      .getRepository(StepEntity)
      .save({ name: 'Extract candidates', agencyId: agency.id, agentId: agent.id, curationStage: 'operational', allowedNextStepIds: [final.id] });
    const classify = await db
      .getRepository(StepEntity)
      .save({ name: 'Classify', agencyId: agency.id, agentId: agent.id, curationStage: 'classify', allowedNextStepIds: [step.id] });
    await db.getRepository(AgencyEntity).update(agency.id, { entryStepId: classify.id });
    stage.options.agencyId = agency.id;
    const evaluator = new MemoryEngineIsolatedEvaluatorService(
      db,
      {
        getModelInstanceAsync: async () => createOpenAI({ apiKey: 'synthetic-local-only', baseURL: provider.baseUrl }).chat(model.name),
      } as never,
      { get: () => new HistoryCurationService(db, {} as never, {} as never, {} as never, {} as never) } as never,
    );
    await evaluator.capture(document, 'project', project.id);
    const report = await evaluator.evaluate(document, 'project', project.id);
    expect(report.passed).toBe(true);
    expect(report.isolated).toBe(true);
    expect(report.inputTokens).toBe(20);
    expect(report.outputTokens).toBe(40);
    expect(calls).toBe(2);
    expect((report.evaluatedSteps as unknown[]).length).toBe(2);
    expect((await engines.read(scopedTarget)).revision.id).toBe(active.revision.id);
    corruptClaim = true;
    const bad = await evaluator.evaluate(document, 'project', project.id);
    expect(bad.passed).toBe(false);
    expect((bad.cases as Array<{ id: string; semanticMatch: boolean }>).find((row) => row.id === 'correction')!.semanticMatch).toBe(false);
    document.stages.find((stage) => stage.kind === 'extraction')!.options.agencyId = '00000000-0000-4000-8000-000000000999';
    const unavailable = await evaluator.evaluate(document, 'project', project.id);
    expect(unavailable.passed).toBe(false);
    expect(calls).toBe(4);
  } finally {
    server.stop(true);
    await db.destroy();
  }
});
