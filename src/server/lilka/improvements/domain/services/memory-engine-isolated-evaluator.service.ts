import { admissionJournalFor } from '@/server/lilka/messages/domain/services/admission-journal';
import { admittedLanguageModel } from '@/server/lilka/messages/domain/services/execution-admission';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { type CurationStageBindings, CurationStageBindingsSchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryCandidateInputSchema } from '@/server/lilka/memories/domain/memory-candidate.types';
import type { MemoryEngineDocument } from '@/server/lilka/memories/domain/memory-engine.types';
import { resolveMemoryAcpSnapshot } from '@/server/lilka/memories/domain/services/memory-engine-acp-snapshot';
import { selectEngineMemories } from '@/server/lilka/memories/domain/services/memory-engine-retrieval.service';
import type { NativeMemoryRecord } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { AcpStreamPort } from '@/server/lilka/messages/domain/contracts/acp-stream.port';
import { StructuredPublicationSession } from '@/server/lilka/messages/domain/services/structured-publication-session';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { gradeMemoryEngineFixture } from './memory-engine-acceptance-grader';
import { MEMORY_ENGINE_FIXTURE_VERSION, MEMORY_ENGINE_FIXTURES } from './memory-engine-evaluation-fixtures';
import { MEMORY_ENGINE_EVALUATION_INSTRUCTIONS } from './memory-engine-evaluation-prompt';
import { parseOperationalEnvelope } from './memory-engine-operational-envelope';

const ResultsSchema = z
  .object({
    results: z.array(z.object({ fixtureId: z.string(), candidates: z.array(MemoryCandidateInputSchema).max(5) }).strict()).max(MEMORY_ENGINE_FIXTURES.length),
  })
  .strict();

/** Uses synthetic evidence and no tools, task, hooks or actual memory writer. */
@Injectable()
export class MemoryEngineIsolatedEvaluatorService {
  constructor(
    @InjectDataSource() private readonly database: DataSource,
    private readonly ai: AiPort,
    private readonly modules: ModuleRef,
  ) {}

  async capture(document: MemoryEngineDocument, scopeType: 'user' | 'project', scopeId: string, restored?: CurationStageBindings) {
    const stage = document.stages.find((entry) => entry.kind === 'extraction');
    if (!stage?.options.agencyId) throw new Error('Configure an executable extraction agency');
    const { HistoryCurationService } = await import('../../../memories/domain/services/history-curation.service.js');
    if (restored)
      await this.modules
        .get(HistoryCurationService, { strict: false })
        .validateAgency('memory', false, stage.options.agencyId, stage.modelRef, { type: scopeType, id: scopeId });
    const bindings = restored
      ? CurationStageBindingsSchema.parse(restored)
      : await this.modules
          .get(HistoryCurationService, { strict: false })
          .validateAgency('memory', false, stage.options.agencyId, stage.modelRef, { type: scopeType, id: scopeId });
    for (const binding of bindings) {
      if (!binding.acpSnapshot) continue;
      const agent = await this.database.getRepository(AgentEntity).findOne({ where: { id: binding.agentId as never }, relations: { acpProvider: true } });
      if (!agent || (agent.scopeProjectId && (scopeType !== 'project' || agent.scopeProjectId !== scopeId)))
        throw new Error('Evaluation ACP agent scope changed');
      await resolveMemoryAcpSnapshot(this.database.manager, agent, binding.acpSnapshot);
    }
    const graph = bindings as Array<
      CurationStageBindings[number] & { allowedNextStepIds?: string[]; entryStepId?: string; finalStepId?: string; failStepId?: string }
    >;
    if (graph.length > 8) throw new Error('Evaluation supports at most eight executable extraction steps');
    if (
      !graph.length ||
      graph.some(
        (binding) =>
          binding.agencyId !== stage.options.agencyId ||
          (!binding.modelSnapshot && !binding.acpSnapshot) ||
          (binding.modelSnapshot && binding.acpSnapshot) ||
          (!binding.acpSnapshot && !binding.modelId) ||
          !binding.systemPrompt ||
          !binding.allowedNextStepIds ||
          !binding.entryStepId,
      )
    )
      throw new Error('The configured graph does not have a complete frozen executor snapshot');
    const ordered: typeof graph = [];
    let id: string | undefined = graph[0].entryStepId;
    while (id) {
      const binding = graph.find((binding) => binding.stepId === id);
      if (!binding) break;
      if (ordered.some((entry) => entry.stepId === binding.stepId)) throw new Error('Evaluation supports an acyclic linear extraction graph');
      ordered.push(binding);
      const executableNext = binding.allowedNextStepIds!.filter((next) => graph.some((entry) => entry.stepId === next));
      if (executableNext.length > 1) throw new Error('Evaluation of branching extraction graphs is unavailable');
      id = executableNext[0];
    }
    if (ordered.length !== graph.length || !ordered.some((binding) => binding.stage === 'operational'))
      throw new Error('Configure one complete linear extraction graph with an operational stage');
    return { bindings, ordered, fingerprint: createHash('sha256').update(JSON.stringify(bindings)).digest('hex') };
  }

  async evaluate(
    document: MemoryEngineDocument,
    scopeType: 'user' | 'project',
    scopeId = '',
    restored?: CurationStageBindings,
    externalSignal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const started = Date.now();
    let executor: Awaited<ReturnType<MemoryEngineIsolatedEvaluatorService['capture']>>;
    try {
      executor = await this.capture(document, scopeType, scopeId, restored);
    } catch {
      return { fixtureVersion: MEMORY_ENGINE_FIXTURE_VERSION, passed: false, error: 'Review the configured executor, scope and supported linear graph' };
    }
    const fixtures = MEMORY_ENGINE_FIXTURES.filter((fixture) => fixture.scope === scopeType);
    let previous = '',
      published = '';
    let inputTokens = 0,
      outputTokens = 0;
    let usageReported = true;
    const evaluatedSteps: Array<{ stepId: string; modelId?: string; acpProviderId?: string; stage: string; usageReported: boolean }> = [];
    const budgetController = new AbortController();
    const deadline = AbortSignal.any([budgetController.signal, AbortSignal.timeout(120000), ...(externalSignal ? [externalSignal] : [])]);
    for (const binding of executor.ordered) {
      const system = [
        binding.systemPrompt,
        binding.description,
        document.stages
          .filter((entry) => entry.kind === 'extraction' || entry.kind === 'consolidation')
          .map((entry) => entry.prompt)
          .join('\n\n'),
        'Isolated stage: ' + binding.stage,
        MEMORY_ENGINE_EVALUATION_INSTRUCTIONS,
        JSON.stringify(z.toJSONSchema(MemoryCandidateInputSchema)),
      ].join('\n');
      const prompt = JSON.stringify({
        scope: scopeType,
        fixtures: fixtures.map(({ id, evidence, existingRecord, skill }) => ({ id, scenario: id, evidence, existingRecord, skill })),
        previousStageOutput: previous,
      });
      let text: string,
        usage: { inputTokens?: number; outputTokens?: number } = {};
      if (binding.acpSnapshot) {
        const currentAgent = await this.database
          .getRepository(AgentEntity)
          .findOne({ where: { id: binding.agentId as never }, relations: { acpProvider: true } });
        if (!currentAgent || (currentAgent.scopeProjectId && (scopeType !== 'project' || currentAgent.scopeProjectId !== scopeId)))
          throw new Error('Evaluation ACP agent scope changed');
        const provider = await resolveMemoryAcpSnapshot(this.database.manager, currentAgent, binding.acpSnapshot);
        const operational = binding.stage === 'operational';
        const publication = new StructuredPublicationSession<unknown>(operational ? ResultsSchema : z.object({ output: z.string().max(100000) }).strict());
        const toolName = operational ? 'publish_memory_evaluation' : 'publish_memory_stage';
        const cwd = await mkdtemp(join(tmpdir(), 'lilka-memory-evaluation-'));
        try {
          const agent = {
            ...currentAgent,
            systemPrompt:
              system +
              `\nACP OUTPUT TRANSPORT: The earlier prohibition on tools applies to application, filesystem, shell, memory and unrelated MCP tools. For this ACP execution, publish exactly one result using only the registered ${toolName} tool. This output contract replaces instructions to return or print JSON in chat. Supply the complete input required by that tool schema, without rendering the result as assistant text. All synthetic-evidence, provenance and grading rules remain in effect. Intermediate stages publish an output string; the operational stage publishes the fixture results. Do not invoke any other tool. Assistant text is not a publication.`,
            model: null,
            modelId: null,
            toolCallPermissions: [],
            linkedMcpIds: [],
            injectSkillMarkdown: false,
            injectKnowledgeContext: false,
            injectProjectMemory: false,
            injectUserMemory: false,
            acpProvider: provider,
            acpOptions: binding.acpSnapshot.options,
            executionSequence: [{ type: 'acp' as const, id: provider.id }],
            resolvedExecutionSequence: [{ type: 'acp' as const, id: provider.id, entity: provider }],
          } as AgentEntity;
          const definition = publication.definition(toolName);
          let emittedBytes = 0;
          const bound = (value: unknown) => {
            emittedBytes += Buffer.byteLength(JSON.stringify(value) ?? '');
            if (emittedBytes > 256000) {
              budgetController.abort(new Error('Evaluation ACP output budget exceeded'));
              deadline.throwIfAborted();
            }
          };
          const iterator = this.modules.get(AcpStreamPort, { strict: false }).generateStream({
            agent,
            engine: { kind: 'acp', id: provider.id },
            history: [],
            userPrompt: prompt,
            workspaceCwd: cwd,
            abortSignal: deadline,
            skills: [],
            permissions: [],
            permittedMcps: [],
            autoApprove: false,
            isolatedEvaluation: true,
            structuredPublication: {
              ...definition,
              publish: (value) => {
                bound(value);
                return definition.publish(value);
              },
            },
            configOverrides: binding.acpSnapshot.options as Record<string, string | boolean>,
            acpCommand: provider.command,
            acpArgs: JSON.stringify(provider.args ?? []),
            acpEnv: JSON.stringify(provider.envData ?? {}),
          });
          let completed = false;
          try {
            while (true) {
              deadline.throwIfAborted();
              const next = await iterator.next();
              if (next.done) {
                completed = true;
                bound(next.value?.text ?? '');
                usage = next.value?.usage ?? {};
                break;
              }
              bound(next.value);
            }
            text = JSON.stringify(publication.read());
          } finally {
            if (!completed) budgetController.abort(new Error('Evaluation ACP consumer stopped'));
            // Return drives the adapter finally even when stopped at a yielded chunk.
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
              await Promise.race([
                iterator.return(undefined),
                new Promise<never>((_, reject) => {
                  timer = setTimeout(() => reject(new Error('Evaluation ACP teardown timed out')), 5000);
                  timer.unref?.();
                }),
              ]);
            } finally {
              if (timer) clearTimeout(timer);
            }
          }
        } finally {
          await rm(cwd, { recursive: true, force: true });
        }
      } else {
        const provider = await this.database.getRepository(ProviderEntity).findOneBy({ id: binding.modelSnapshot!.providerId });
        const currentModel = await this.database.getRepository(ModelEntity).findOneBy({ id: binding.modelId as never });
        if (!provider || !currentModel) throw new Error('Evaluation model dependency is unavailable');
        const model = { ...currentModel, ...binding.modelSnapshot, provider };
        const instance = await this.ai.getModelInstanceAsync({
          name: model.name,
          provider: { name: provider.name, apiKey: provider.apiKey ?? '', baseUrl: provider.baseUrl ?? '', authFields: provider.authFields ?? [] },
        });
        const sdk = await loadAiRuntime();
        const result = await sdk.generateText({
          model: admittedLanguageModel(instance as object, {
            team: `memory-evaluation:${scopeType}:${scopeId}`,
            provider: provider.id,
            signal: deadline,
            journal: admissionJournalFor(this.database),
          }) as typeof instance,
          temperature: 0,
          maxOutputTokens: 6000,
          maxRetries: 0,
          abortSignal: deadline,
          system,
          prompt,
        });
        text = result.text;
        usage = result.totalUsage;
      }
      deadline.throwIfAborted();
      previous = text;
      if (binding.stage === 'operational') {
        if (published) throw new Error('Evaluation requires a single complete operational publication');
        ResultsSchema.parse(parseOperationalEnvelope(text));
        published = text;
      }
      const stepUsageReported = typeof usage.inputTokens === 'number' && typeof usage.outputTokens === 'number';
      usageReported &&= stepUsageReported;
      inputTokens += usage.inputTokens ?? 0;
      outputTokens += usage.outputTokens ?? 0;
      evaluatedSteps.push({
        stepId: binding.stepId,
        ...(binding.acpSnapshot ? { acpProviderId: binding.acpSnapshot.providerId } : { modelId: binding.modelId }),
        stage: binding.stage,
        usageReported: stepUsageReported,
      });
    }
    if (executor.bindings.some((binding) => binding.acpSnapshot)) await this.capture(document, scopeType, scopeId, executor.bindings);
    const parsed = ResultsSchema.parse(parseOperationalEnvelope(published));
    const cases = fixtures.map((fixture) => gradeMemoryEngineFixture(document, fixture, parsed.results));
    const knownRows = parsed.results.length === fixtures.length && parsed.results.every((row) => fixtures.some((fixture) => fixture.id === row.fixtureId));
    const record = (
      id: string,
      path: string,
      validity: 'current' | 'superseded' | 'review',
      basis: 'observation' | 'hypothesis' = 'observation',
    ): NativeMemoryRecord => ({
      id,
      path,
      title: 'CDS confirmed procedure',
      body: 'CDS project knowledge supported by authorized observations',
      revision: 1,
      digest: id,
      deleted: false,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      sourceIds: [fixtures[0].evidence[0].id],
      taskId: null,
      metadata: { kind: 'context', validity, claims: [{ text: 'CDS project knowledge', sourceIds: [fixtures[0].evidence[0].id], basis }] },
    });
    const syntheticRecords = [
      record('current', 'domain/cds.md', 'current'),
      record('old', 'domain/old.md', 'superseded'),
      record('review', 'domain/review.md', 'review'),
      record('guess', 'domain/guess.md', 'current', 'hypothesis'),
      record('principal', 'memory.md', 'current'),
    ];
    const retrieval = selectEngineMemories(document, syntheticRecords, { query: 'CDS' });
    const retrievalCases = [
      { id: 'current-supported-only', passed: retrieval.records.length === 1 && retrieval.records[0].id === 'current' },
      { id: 'bounded-context', passed: retrieval.bytes <= document.retrieval.maxCharacters && retrieval.records.length <= document.retrieval.maxResults },
      { id: 'no-irrelevant-retrieval', passed: selectEngineMemories(document, syntheticRecords, { query: 'unrelated-absent-topic' }).records.length === 0 },
    ];
    return {
      fixtureVersion: MEMORY_ENGINE_FIXTURE_VERSION,
      passed: knownRows && cases.every((entry) => entry.passed) && retrievalCases.every((entry) => entry.passed),
      cases,
      knownRows,
      retrievalCases,
      executorSnapshot: executor.bindings,
      executorFingerprint: executor.fingerprint,
      evaluatedSteps,
      accuracy: cases.filter((entry) => entry.passed).length / cases.length,
      latencyMs: Date.now() - started,
      inputTokens: usageReported ? inputTokens : null,
      outputTokens: usageReported ? outputTokens : null,
      usageReported,
      knownUsage: { inputTokens, outputTokens },
      isolated: true,
    };
  }
}

export { parseOperationalEnvelope } from './memory-engine-operational-envelope';
