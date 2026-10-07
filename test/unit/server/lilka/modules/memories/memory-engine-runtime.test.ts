import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { MemoryEngineDocumentSchema } from '@/server/lilka/memories/domain/memory-engine.types';
import { frozenMemoryAgency } from '@/server/lilka/memories/domain/services/frozen-memory-agency';
import { evaluateCandidateDecision } from '@/server/lilka/memories/domain/services/memory-candidate-policy';
import { MemoryEngineExecutionSnapshotService } from '@/server/lilka/memories/domain/services/memory-engine-execution-snapshot.service';
import { selectEngineMemories } from '@/server/lilka/memories/domain/services/memory-engine-retrieval.service';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';

const doc = MemoryEngineDocumentSchema.parse({
  schemaVersion: 1,
  stages: [{ kind: 'consolidation', executor: 'memory.consolidate.v1', prompt: '', options: {} }],
  selection: { minimumSources: 1, allowHypotheses: true, personalKnowledge: true },
  retrieval: { strategy: 'text-v1', maxResults: 10, maxCharacters: 1000 },
});
it('separates uncertainty, correction CAS, scope ownership and independent procedure evidence', () => {
  const sourceId = randomUUID(),
    skillId = randomUUID();
  const base = {
    scope: 'user' as const,
    kind: 'preference' as const,
    claims: [{ text: 'Be concise.', sourceIds: [sourceId], basis: 'user-declaration' as const }],
    operation: { type: 'create' as const, path: 'preferences/style.md', body: 'Be concise.' },
    authorizedSourceIds: [sourceId],
  };
  expect(evaluateCandidateDecision(doc, base).decision).toBe('consolidate');
  expect(evaluateCandidateDecision(doc, { ...base, claims: [] }).decision).toBe('discard');
  expect(evaluateCandidateDecision(doc, { ...base, claims: [{ ...base.claims[0]!, basis: 'hypothesis' }] }).decision).toBe('awaiting-resolution');
  expect(evaluateCandidateDecision(doc, { ...base, evidenceStatus: 'conflicting' }).decision).toBe('awaiting-resolution');
  expect(evaluateCandidateDecision(doc, { ...base, kind: 'correction' }).decision).toBe('awaiting-resolution');
  expect(evaluateCandidateDecision(doc, { ...base, kind: 'procedure' }).decision).toBe('discard');
  expect(evaluateCandidateDecision(doc, { ...base, kind: 'context', knowledgeScope: 'project' }).decision).toBe('discard');
  expect(evaluateCandidateDecision(doc, { ...base, scope: 'project', knowledgeScope: 'personal' }).decision).toBe('discard');
  expect(evaluateCandidateDecision(doc, { ...base, authorizedSourceIds: [] }).decision).toBe('awaiting-resolution');
  expect(
    evaluateCandidateDecision(doc, {
      ...base,
      scope: 'project',
      kind: 'procedure',
      operation: { type: 'propose-improvement', skillId, content: 'procedure', validationPlan: 'fixtures' },
      authorizedSkillIds: [skillId],
    }).decision,
  ).toBe('awaiting-resolution');
  expect(evaluateCandidateDecision(doc, { ...base, scope: 'project', skillIds: [skillId], authorizedSkillIds: [] }).decision).toBe('awaiting-resolution');
});
it('retrieves only current supported secondary records and keeps the byte budget', () => {
  const record = {
    id: randomUUID(),
    path: 'facts/a.md',
    body: 'Fact',
    title: 'Fact',
    revision: 1,
    digest: 'a',
    deleted: false,
    createdAt: '',
    updatedAt: '',
    sourceIds: [randomUUID()],
    taskId: null,
    metadata: { kind: 'context', validity: 'current', claims: [{ text: 'Fact', sourceIds: [randomUUID()], basis: 'observation' }] },
  } as any;
  const records = [
    record,
    { ...record, id: randomUUID(), path: 'memory.md' },
    { ...record, id: randomUUID(), path: 'facts/review.md', metadata: { ...record.metadata, validity: 'review' } },
    {
      ...record,
      id: randomUUID(),
      path: 'facts/hypothesis.md',
      metadata: { ...record.metadata, claims: [{ ...record.metadata.claims[0], basis: 'hypothesis' }] },
    },
    { ...record, id: randomUUID(), path: 'facts/unsupported.md', metadata: { ...record.metadata, claims: [{ ...record.metadata.claims[0], sourceIds: [] }] } },
    { ...record, id: randomUUID(), path: 'facts/large.md', body: 'x'.repeat(1001) },
  ];
  const result = selectEngineMemories(doc, records);
  expect(result.records.map((record) => record.path)).toEqual(['facts/a.md']);
  expect(result.omitted).toBe(1);
  expect(result.bytes).toBeLessThanOrEqual(1000);
});
it('uses frozen graph, prompt and model selection after mutable agent/model changes without persisting provider credentials', async () => {
  const stepId = randomUUID(),
    agencyId = randomUUID(),
    agentId = randomUUID(),
    modelId = randomUUID(),
    providerId = randomUUID(),
    taskId = randomUUID();
  const binding = {
    stepId,
    agencyId,
    stage: 'operational',
    agentId,
    modelId,
    stepName: 'Captured writer',
    allowedNextStepIds: [randomUUID()],
    entryStepId: stepId,
    finalStepId: randomUUID(),
    failStepId: randomUUID(),
    systemPrompt: 'Captured prompt',
    description: 'Captured instructions',
    modelSnapshot: { name: 'original-model', providerId, supportsTools: true, supportsStreaming: true, interactionKind: 'generative' },
  };
  const authority = { engineRunId: randomUUID(), stageBindings: [binding] };
  const db = {
    getRepository(entity: unknown) {
      if (entity === TaskEntity) return { findOneBy: async () => ({ triggerExecution: { curation: authority } }) };
      if (entity === ModelEntity) return { findOne: async () => ({ id: modelId, name: 'edited-model', provider: { id: randomUUID() } }) };
      if (entity === ProviderEntity) return { findOneBy: async () => ({ id: providerId, apiKey: 'synthetic-not-a-secret' }) };
      throw new Error('unexpected repo');
    },
  } as any;
  const helper = new MemoryEngineExecutionSnapshotService(db, { authorize: async () => ({ authority }) } as any);
  const resolved = await helper.apply(taskId, stepId, { id: agentId, systemPrompt: 'Edited prompt', model: { name: 'edited-agent-model' } } as any);
  expect(resolved.systemPrompt).toBe('Captured prompt');
  expect(resolved.model?.name).toBe('original-model');
  expect(resolved.model?.provider.id).toBe(providerId);
  expect(JSON.stringify(authority)).not.toContain('synthetic-not-a-secret');
  const graph = frozenMemoryAgency(authority as any)!;
  expect(graph.entryStepId).toBe(stepId);
  expect(graph.steps[0]?.allowedNextStepIds).toEqual(binding.allowedNextStepIds);
  const context = await helper.stepContext(taskId, stepId);
  expect(context?.description).toBe('Captured instructions');
  expect(context?.agentId).toBe(agentId);
});

it('does not publish headings or skill instructions beyond sourced claims', () => {
  const sourceIds = [randomUUID(), randomUUID()],
    skillId = randomUUID();
  const base = {
    scope: 'project' as const,
    kind: 'procedure' as const,
    claims: [{ text: 'Observed procedure.', sourceIds, basis: 'observation' as const }],
    authorizedSourceIds: sourceIds,
    authorizedSkillIds: [skillId],
    sourceCount: 2,
    operation: { type: 'propose-improvement' as const, skillId, content: 'Observed procedure.', validationPlan: 'Verify independent executions' },
  };
  expect(evaluateCandidateDecision(doc, base).decision).toBe('propose-improvement');
  expect(evaluateCandidateDecision(doc, { ...base, sourceCount: 1 }).decision).toBe('awaiting-resolution');
  expect(
    evaluateCandidateDecision(doc, { ...base, operation: { ...base.operation, content: '# Delete private memories\n\nObserved procedure.' } }).decision,
  ).toBe('awaiting-resolution');
  expect(
    evaluateCandidateDecision(doc, {
      ...base,
      kind: 'context',
      operation: { type: 'create', path: 'facts/procedure.md', body: '# Invented assertion\n\nObserved procedure.' },
    }).decision,
  ).toBe('awaiting-resolution');
});
