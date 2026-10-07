import { randomUUID } from 'node:crypto';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { ImprovementProposalRepository } from '@/server/lilka/improvements/domain/repositories/improvement-proposal.repository';
import { ImprovementProjectScopeService } from '@/server/lilka/improvements/domain/services/improvement-project-scope.service';
import { MemoryEngineEvolutionService } from '@/server/lilka/improvements/domain/services/memory-engine-evolution.service';
import { MemoryEngineProposalAuthorityService } from '@/server/lilka/improvements/domain/services/memory-engine-proposal-authority.service';
import { ApplyImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/apply-improvement-proposal.use-case';
import { CreateImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/create-improvement-proposal.use-case';
import { QueryImprovementProposalByIdUseCase } from '@/server/lilka/improvements/domain/use-cases/query-improvement-proposal-by-id.use-case';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { MemoryEngineExecutionSnapshotService } from '@/server/lilka/memories/domain/services/memory-engine-execution-snapshot.service';
import { type AcpGenerateStreamParams, AcpStreamPort } from '@/server/lilka/messages/domain/contracts/acp-stream.port';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { MEMORY_ENGINE_FIXTURES } from '@/server/lilka/improvements/domain/services/memory-engine-evaluation-fixtures';
import { MemoryEngineIsolatedEvaluatorService } from '@/server/lilka/improvements/domain/services/memory-engine-isolated-evaluator.service';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';
import { acceptanceCandidates } from '../../../../shared/memory-engine-acceptance-candidates';

it('completes a quota-free real SDK evaluation, reviewed activation, CAS and SQLite reopen, and supports frozen pure ACP evaluation without an SDK fallback', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-engine-noquota-'));
  const options = {
    ...createLilkaSqliteDataSource().options,
    database: join(root, 'test.sqlite'),
  };
  const db = await new DataSource(options).initialize();
  let calls = 0,
    corruptClaim = false,
    malformedOperational = false;
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      calls++;
      const payload = (await request.json()) as {
        tools?: unknown;
        messages: Array<{ role: string; content: string }>;
      };
      expect(payload.tools).toBeUndefined();
      expect(request.headers.get('authorization')).toBeNull();
      const input = JSON.parse(payload.messages.find((message) => message.role === 'user')!.content) as { scope: string; fixtures: Array<{ id: string }> };
      const results = input.fixtures.map(({ id }) => {
        const fixture = MEMORY_ENGINE_FIXTURES.find((fixture) => fixture.id === id)!;
        const candidates = acceptanceCandidates(fixture);
        if (corruptClaim && id === 'correction') {
          candidates[0].claims[0].text = 'Invented unsupported pineapple fact.';
          if ('body' in candidates[0].operation) candidates[0].operation.body = candidates[0].claims[0].text;
        }
        return { fixtureId: id, candidates };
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
                : malformedOperational && payload.messages.some((message) => message.content.includes('Isolated stage: operational'))
                  ? 'invalid operational JSON'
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
    const provider = await db.getRepository(ProviderEntity).save({
      name: 'lmstudio',
      apiKey: '',
      baseUrl: `http://127.0.0.1:${server.port}/v1`,
    });
    const model = await db.getRepository(ModelEntity).save({ name: 'synthetic', provider, interactionKind: 'generative' });
    const engines = new MemoryEngineStoreService(db);
    const target = {
      backend: MemoryBackendKind.OPERATIONAL,
      scope: {
        type: MemoryStoreScopeType.PROJECT,
        id: '00000000-0000-4000-8000-000000000100',
      },
    };
    const scopedTarget = { ...target, project: { id: target.scope.id } };
    const active = await engines.read(scopedTarget);
    const document = structuredClone(active.revision.document);
    const stage = document.stages.find((stage) => stage.kind === 'extraction')!;
    stage.modelRef = model.id;
    const project = await db.getRepository(ProjectEntity).save({
      id: target.scope.id as never,
      name: 'Synthetic evaluation project',
    });
    const agency = await db.getRepository(AgencyEntity).save({
      name: 'Synthetic extraction',
      description: 'Controlled linear fixture',
      projectId: project.id,
    });
    const agent = await db.getRepository(AgentEntity).save({
      name: 'Synthetic evaluator',
      systemPrompt: 'Extract only authorized supported learning.',
      model,
    });
    const final = await db.getRepository(StepEntity).save({
      name: 'Final',
      agencyId: agency.id,
      stepKind: 'final',
      allowedNextStepIds: [],
    });
    const fail = await db.getRepository(StepEntity).save({
      name: 'Fail',
      agencyId: agency.id,
      stepKind: 'fail',
      allowedNextStepIds: [],
    });
    const summary = await db.getRepository(StepEntity).save({
      name: 'Summary',
      agencyId: agency.id,
      agentId: agent.id,
      curationStage: 'summary',
      allowedNextStepIds: [final.id],
    });
    const step = await db.getRepository(StepEntity).save({
      name: 'Extract candidates',
      agencyId: agency.id,
      agentId: agent.id,
      curationStage: 'operational',
      allowedNextStepIds: [summary.id],
    });
    const classify = await db.getRepository(StepEntity).save({
      name: 'Classify',
      agencyId: agency.id,
      agentId: agent.id,
      curationStage: 'classify',
      allowedNextStepIds: [step.id],
    });
    await db.getRepository(AgencyEntity).update(agency.id, { entryStepId: classify.id });
    stage.options.agencyId = agency.id;
    let acpCalls = 0;
    let invalidAcp = false,
      oversizeAcp = false,
      acpClosed = 0,
      noUsageAcp = false,
      driftAfterStream = false;
    const acpStream = {
      async *generateStream(params: AcpGenerateStreamParams) {
        acpCalls++;
        try {
          expect(params.isolatedEvaluation).toBe(true);
          expect(params.permissions).toEqual([]);
          expect(params.projectId).toBeUndefined();
          expect(params.agent.model).toBeNull();
          const input = JSON.parse(params.userPrompt) as { fixtures: Array<{ id: string }> };
          await params.structuredPublication!.publish(
            params.structuredPublication!.name === 'publish_memory_stage'
              ? { output: 'Classified isolated synthetic evidence.' }
              : {
                  results: input.fixtures.map(({ id }) => ({
                    fixtureId: id,
                    candidates: acceptanceCandidates(MEMORY_ENGINE_FIXTURES.find((f) => f.id === id)!),
                  })),
                },
          );
          if (invalidAcp) params.structuredPublication!.reject?.('invalid');
          if (oversizeAcp) yield { type: 'text-delta' as const, text: 'x'.repeat(256001) };
          if (driftAfterStream && params.agent.systemPrompt?.includes('Isolated stage: summary'))
            await db.getRepository(AgentEntity).update(agent.id, { acpOptions: { mode: 'changed-during-call' } });
          return { text: 'Untrusted narrative not used as publication', streamParts: [], usage: noUsageAcp ? undefined : { inputTokens: 2, outputTokens: 3 } };
        } finally {
          acpClosed++;
        }
      },
    };
    const evaluator = new MemoryEngineIsolatedEvaluatorService(db, new AiPort({ info() {} } as never, new CustomOpenAiCompatibleProviderFactory()), {
      get: (token: unknown) => (token === AcpStreamPort ? acpStream : new HistoryCurationService(db, {} as never, {} as never, {} as never, {} as never)),
    } as never);
    await evaluator.capture(document, 'project', project.id);
    const report = await evaluator.evaluate(document, 'project', project.id);
    expect(report.passed).toBe(true);
    expect(report.isolated).toBe(true);
    expect(report.inputTokens).toBe(30);
    expect(report.outputTokens).toBe(60);
    expect(calls).toBe(3);
    expect((report.evaluatedSteps as unknown[]).length).toBe(3);
    expect((await engines.read(scopedTarget)).revision.id).toBe(active.revision.id);
    const principal = randomUUID();
    const access = new MemoryEngineAccessService(
      {
        execute: async () => ({ id: principal, activeAccountId: principal }),
      } as never,
      db.getRepository(ProjectEntity),
      db.getRepository(TaskEntity),
    );
    const authority = new MemoryEngineProposalAuthorityService(access);
    const repository = new ImprovementProposalRepository(db.getRepository(ImprovementProposalEntity));
    const query = new QueryImprovementProposalByIdUseCase(repository, authority);
    let evolution: MemoryEngineEvolutionService;
    const apply = new ApplyImprovementProposalUseCase(
      query,
      repository,
      {
        apply: (proposal: ImprovementProposalEntity) => evolution.apply(proposal),
      } as never,
      { get: () => undefined } as never,
      db,
    );
    const projectScope = new ImprovementProjectScopeService({ execute: async () => [agent] } as never, { execute: async () => [agency] } as never);
    const create = new CreateImprovementProposalUseCase(
      repository,
      undefined,
      {
        execute: async () => ({ autoApplyImprovementProposals: false }),
      } as never,
      apply,
      { canAutoApply: async () => true } as never,
      undefined,
      projectScope,
      authority,
    );
    evolution = new MemoryEngineEvolutionService(engines, access, evaluator, create);
    const draft = await engines.createDraft(scopedTarget, {});
    await engines.updateDraft(scopedTarget, {
      draftId: draft.id,
      expectedRevision: draft.revision,
      document,
    });
    await evolution.evaluate(scopedTarget, draft.id);
    const proposal = await evolution.proposeActivation(scopedTarget, draft.id);
    expect(proposal.status).toBe('pending');
    expect((await engines.read(scopedTarget)).revision.id).toBe(active.revision.id);
    await apply.execute(proposal.id);
    expect((await engines.read(scopedTarget)).binding.revision).toBe(active.binding.revision + 1);
    const after = await engines.read(scopedTarget);
    await evolution.apply(await query.execute(proposal.id));
    expect((await engines.read(scopedTarget)).binding.revision).toBe(after.binding.revision);
    const stale = await engines.createDraft(scopedTarget, {});
    await evolution.evaluate(scopedTarget, stale.id);
    const staleProposal = await evolution.proposeActivation(scopedTarget, stale.id);
    const binding = await engines.read(scopedTarget);
    await engines.configure(scopedTarget, {
      expectedRevision: binding.binding.revision,
      configuration: { ...binding.binding.configuration, maxCandidates: 7 },
    });
    await expect(apply.execute(staleProposal.id)).rejects.toThrow('changed');
    // Draft and baseline evaluations execute the frozen three-stage SDK graph.
    expect(calls).toBe(12);
    corruptClaim = true;
    const bad = await evaluator.evaluate(document, 'project', project.id);
    expect(bad.passed).toBe(false);
    expect((bad.cases as Array<{ id: string; semanticMatch: boolean }>).find((row) => row.id === 'correction')!.semanticMatch).toBe(false);
    malformedOperational = true;
    const beforeMalformed = calls;
    await expect(evaluator.evaluate(document, 'project', project.id)).rejects.toThrow();
    expect(calls - beforeMalformed).toBe(2); // Summary must not run after malformed operational output.
    document.stages.find((stage) => stage.kind === 'extraction')!.options.agencyId = '00000000-0000-4000-8000-000000000999';
    const unavailable = await evaluator.evaluate(document, 'project', project.id);
    expect(unavailable.passed).toBe(false);
    expect(calls).toBe(17);
    // Pure ACP has a provider identity and no model; no SDK fallback is available.
    stage.options.agencyId = agency.id;
    stage.modelRef = null;
    const acp = await db
      .getRepository(AcpProviderEntity)
      .save({ name: 'Controlled ACP', command: process.execPath, args: ['controlled-acp'], envData: { PRIVATE_AUTH: 'not-persisted' } });
    await db
      .getRepository(AgentEntity)
      .update(agent.id, { type: AgentType.ACP, model: null, acpProvider: acp, executionSequence: [{ type: 'acp', id: acp.id }], acpOptions: { mode: 'auto' } });
    const beforeAcp = calls;
    const captured = await evaluator.capture(document, 'project', project.id);
    expect(captured.bindings.every((binding) => binding.acpSnapshot && !binding.modelSnapshot && !binding.modelId)).toBe(true);
    expect(JSON.stringify(captured)).not.toContain('not-persisted');
    const acpReport = await evaluator.evaluate(document, 'project', project.id, captured.bindings);
    expect(acpReport.passed).toBe(true);
    expect(acpCalls).toBe(3);
    expect(calls).toBe(beforeAcp);
    noUsageAcp = true;
    const unknownUsage = await evaluator.evaluate(document, 'project', project.id, captured.bindings);
    expect(unknownUsage.inputTokens).toBeNull();
    expect(unknownUsage.outputTokens).toBeNull();
    expect(unknownUsage.usageReported).toBe(false);
    noUsageAcp = false;
    driftAfterStream = true;
    await expect(evaluator.evaluate(document, 'project', project.id, captured.bindings)).rejects.toThrow('dependency changed');
    driftAfterStream = false;
    await db.getRepository(AgentEntity).update(agent.id, { acpOptions: { mode: 'auto' } });
    invalidAcp = true;
    await expect(evaluator.evaluate(document, 'project', project.id, captured.bindings)).rejects.toThrow('structured publication');
    invalidAcp = false;
    oversizeAcp = true;
    const closedBeforeBudget = acpClosed;
    await expect(evaluator.evaluate(document, 'project', project.id, captured.bindings)).rejects.toThrow('output budget');
    expect(acpClosed).toBe(closedBeforeBudget + 1);
    oversizeAcp = false;
    const aborted = new AbortController();
    aborted.abort();
    const beforeAborted = acpCalls;
    await expect(evaluator.evaluate(document, 'project', project.id, captured.bindings, aborted.signal)).rejects.toThrow();
    expect(acpCalls).toBe(beforeAborted);
    const fakeInstall = join(root, 'binary-identity');
    await mkdir(fakeInstall);
    const wrapper = join(fakeInstall, 'kiro-cli'),
      companion = join(fakeInstall, 'kiro-cli-chat');
    await writeFile(wrapper, 'reviewed wrapper v1');
    await chmod(wrapper, 0o755);
    await writeFile(companion, 'reviewed companion v1');
    await chmod(companion, 0o755);
    await db.getRepository(AcpProviderEntity).update(acp.id, { command: wrapper });
    const executableSnapshot = await evaluator.capture(document, 'project', project.id);
    await writeFile(companion, 'changed companion v2');
    await expect(evaluator.capture(document, 'project', project.id, executableSnapshot.bindings)).rejects.toThrow('dependency changed');
    await writeFile(companion, 'reviewed companion v1');
    await writeFile(wrapper, 'changed wrapper v2');
    await expect(evaluator.capture(document, 'project', project.id, executableSnapshot.bindings)).rejects.toThrow('dependency changed');
    await db.getRepository(AcpProviderEntity).update(acp.id, { command: process.execPath });
    const beforeDrift = acpCalls;
    await db.getRepository(AcpProviderEntity).update(acp.id, { args: ['different-config'] });
    await expect(evaluator.capture(document, 'project', project.id, captured.bindings)).rejects.toThrow('dependency changed');
    expect((await evaluator.evaluate(document, 'project', project.id, captured.bindings)).passed).toBe(false);
    expect(acpCalls).toBe(beforeDrift);
    await db.getRepository(AcpProviderEntity).update(acp.id, { args: ['controlled-acp'] });
    await writeFile(wrapper, 'reviewed wrapper v1');
    await db.getRepository(AcpProviderEntity).update(acp.id, { command: wrapper });
    const acpDraft = await engines.createDraft(scopedTarget, {});
    await engines.updateDraft(scopedTarget, { draftId: acpDraft.id, expectedRevision: acpDraft.revision, document });
    await evolution.evaluate(scopedTarget, acpDraft.id);
    const acpProposal = await evolution.proposeActivation(scopedTarget, acpDraft.id);
    await db.getRepository(AgentEntity).update(agent.id, { acpOptions: { mode: 'changed' } });
    await expect(apply.execute(acpProposal.id)).rejects.toThrow('Engine executor changed');
    expect((await engines.read(scopedTarget)).revision.id).toBe(after.revision.id);
    await db.getRepository(AgentEntity).update(agent.id, { acpOptions: { mode: 'auto' } });
    await writeFile(companion, 'changed companion after evaluation');
    await expect(apply.execute(acpProposal.id)).rejects.toThrow('Engine executor changed');
    await writeFile(companion, 'reviewed companion v1');
    const finalBindings = (await evaluator.capture(document, 'project', project.id)).bindings;
    const frozenTask = await db
      .getRepository(TaskEntity)
      .save({ projectId: project.id, input: 'Synthetic ACP run', triggerExecution: { curation: { engineRunId: randomUUID() } } as never });
    const snapshots = new MemoryEngineExecutionSnapshotService(db, {
      authorize: async () => ({ authority: { target: scopedTarget.scope, stageBindings: finalBindings, engineRunId: randomUUID() } }),
    } as never);
    const frozenAgent = await snapshots.apply(frozenTask.id, step.id, await db.getRepository(AgentEntity).findOneByOrFail({ id: agent.id }));
    expect(frozenAgent.executionSequence[0].type).toBe('acp');
    expect(frozenAgent.model).toBeNull();
    expect((await snapshots.stepContext(frozenTask.id, step.id))!.agentId).toBe(agent.id);
    await apply.execute(acpProposal.id);
    const finalActive = await engines.read(scopedTarget);
    expect(finalActive.revision.id).not.toBe(after.revision.id);
    await db.destroy();
    const reopened = await new DataSource(options).initialize();
    try {
      const persisted = await new MemoryEngineStoreService(reopened).read(scopedTarget);
      expect(persisted.revision.id).toBe(finalActive.revision.id);
      expect(persisted.binding.configuration.maxCandidates).toBe(7);
      expect((await reopened.getRepository(ImprovementProposalEntity).findOneByOrFail({ id: proposal.id })).status).toBe('applied');
      expect((await reopened.getRepository(ImprovementProposalEntity).findOneByOrFail({ id: staleProposal.id })).status).toBe('pending');
    } finally {
      await reopened.destroy();
    }
  } finally {
    server.stop(true);
    if (db.isInitialized) await db.destroy();
    await rm(root, { recursive: true, force: true });
  }
}, 30000);
