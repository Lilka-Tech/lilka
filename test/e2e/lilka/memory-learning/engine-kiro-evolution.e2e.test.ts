import 'reflect-metadata';
import { Database } from 'bun:sqlite';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT } from '@/server/lilka/agents/outbound/seed/memory-manager-agent.prompt';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { ImprovementProposalRepository } from '@/server/lilka/improvements/domain/repositories/improvement-proposal.repository';
import { ImprovementProjectScopeService } from '@/server/lilka/improvements/domain/services/improvement-project-scope.service';
import { MemoryEngineEvolutionService } from '@/server/lilka/improvements/domain/services/memory-engine-evolution.service';
import { MemoryEngineIsolatedEvaluatorService } from '@/server/lilka/improvements/domain/services/memory-engine-isolated-evaluator.service';
import { MemoryEngineProposalAuthorityService } from '@/server/lilka/improvements/domain/services/memory-engine-proposal-authority.service';
import { ApplyImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/apply-improvement-proposal.use-case';
import { CreateImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/create-improvement-proposal.use-case';
import { QueryImprovementProposalByIdUseCase } from '@/server/lilka/improvements/domain/use-cases/query-improvement-proposal-by-id.use-case';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { AcpStreamPort } from '@/server/lilka/messages/domain/contracts/acp-stream.port';
import { AcpUserPromptCoordinator } from '@/server/lilka/messages/domain/services/acp-user-prompt-coordinator.service';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import { AcpProcessManager } from '@/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { createLilkaSqliteDataSource } from '../../../shared/lilka-sqlite-test-db';

const run = process.env.LILKA_VALIDATE_REAL_KIRO_ENGINE === '1' ? it : it.skip;
run(
  'evaluates and activates USER and PROJECT engines with real Kiro structured publications, CAS and SQLite reopen',
  async () => {
    const reportPath = resolve(process.env.LILKA_VALIDATION_KIRO_ENGINE_OUTPUT ?? 'docs/sdd/evidence/memory-learning-kiro-engine-evolution.json');
    const sourceDb = new Database(process.env.LILKA_VALIDATION_SOURCE_DB ?? join(homedir(), '.lilka/lilka.db'), { readonly: true });
    let stored: { name: string; command: string; args: string | null; envData: string | null };
    try {
      stored = sourceDb.query('SELECT name,command,args,envData FROM acp_provider_entity WHERE name=?').get('Kiro') as typeof stored;
    } finally {
      sourceDb.close();
    }
    if (!stored) throw new Error('Configured Kiro provider unavailable');
    const report: { passed: boolean; provider: string; selectedModel: string; scopes: unknown[]; publications: unknown[]; error?: string } = {
      passed: false,
      provider: 'Kiro',
      selectedModel: 'provider default; model is not exposed by ACP',
      scopes: [],
      publications: [],
    };
    const logger = { info() {}, warn() {}, debug() {}, error() {}, setContext() {} };
    const adapter = new AcpStreamAdapter(
      new AcpProcessManager(logger as never),
      new FileValidationService(logger as never),
      {
        execute: async () => {
          throw new Error('Ordinary tools forbidden');
        },
      } as never,
      { get: () => undefined } as never,
      {} as never,
      new AcpUserPromptCoordinator(),
      new StreamIdlePauseTracker(),
      logger as never,
    );
    const root = await mkdtemp(join(tmpdir(), 'lilka-kiro-engine-cycle-'));
    try {
      for (const scopeType of [MemoryStoreScopeType.USER, MemoryStoreScopeType.PROJECT]) {
        const dbOptions = { ...createLilkaSqliteDataSource().options, database: join(root, `${scopeType}.sqlite`) };
        const db = await new DataSource(dbOptions).initialize();
        try {
          const principal = randomUUID();
          const project =
            scopeType === MemoryStoreScopeType.PROJECT ? await db.getRepository(ProjectEntity).save({ name: 'Synthetic Kiro engine evaluation' }) : null;
          const access = new MemoryEngineAccessService(
            { execute: async () => ({ id: principal, activeAccountId: principal }) } as never,
            db.getRepository(ProjectEntity),
            db.getRepository(TaskEntity),
          );
          const engines = new MemoryEngineStoreService(db);
          const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: scopeType, id: project?.id ?? principal }, ...(project ? { project } : {}) };
          const active = await engines.read(input);
          const acp = await db
            .getRepository(AcpProviderEntity)
            .save({ name: 'Kiro', command: stored.command, args: stored.args?.split(',') ?? [], envData: stored.envData ? JSON.parse(stored.envData) : null });
          const agent = await db.getRepository(AgentEntity).save({
            name: 'Isolated Kiro evaluator',
            type: AgentType.ACP,
            model: null,
            acpProvider: acp,
            executionSequence: [{ type: 'acp', id: acp.id }],
            acpOptions: {},
            systemPrompt: OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT,
          });
          const agency = await db
            .getRepository(AgencyEntity)
            .save({ name: 'Owned Kiro extraction', description: 'Synthetic frozen extraction', projectId: project?.id ?? null });
          const final = await db.getRepository(StepEntity).save({ name: 'Final', agencyId: agency.id, stepKind: 'final', allowedNextStepIds: [] });
          await db.getRepository(StepEntity).save({ name: 'Fail', agencyId: agency.id, stepKind: 'fail', allowedNextStepIds: [] });
          const step = await db
            .getRepository(StepEntity)
            .save({ name: 'Operational publication', agencyId: agency.id, agentId: agent.id, curationStage: 'operational', allowedNextStepIds: [final.id] });
          await db.getRepository(AgencyEntity).update(agency.id, { entryStepId: step.id });
          const document = structuredClone(active.revision.document);
          const extraction = document.stages.find((stage) => stage.kind === 'extraction')!;
          extraction.options.agencyId = agency.id;
          extraction.modelRef = null;
          const stream = {
            async *generateStream(params: Parameters<AcpStreamPort['generateStream']>[0]) {
              const definition = params.structuredPublication!;
              return yield* adapter.generateStream({
                ...params,
                structuredPublication: {
                  ...definition,
                  publish: async (value: unknown) => {
                    await definition.publish(value);
                    report.publications.push({ scope: scopeType, value });
                  },
                },
              } as never);
            },
          };
          const evaluator = new MemoryEngineIsolatedEvaluatorService(
            db,
            {
              getModelInstanceAsync: async () => {
                throw new Error('SDK fallback forbidden');
              },
            } as never,
            {
              get: (token: unknown) => (token === AcpStreamPort ? stream : new HistoryCurationService(db, {} as never, {} as never, {} as never, {} as never)),
            } as never,
          );
          const authority = new MemoryEngineProposalAuthorityService(access);
          const repository = new ImprovementProposalRepository(db.getRepository(ImprovementProposalEntity));
          const query = new QueryImprovementProposalByIdUseCase(repository, authority);
          let evolution: MemoryEngineEvolutionService;
          const apply = new ApplyImprovementProposalUseCase(
            query,
            repository,
            { apply: (proposal: ImprovementProposalEntity) => evolution.apply(proposal) } as never,
            { get: () => undefined } as never,
            db,
          );
          const projectScope = new ImprovementProjectScopeService({ execute: async () => [agent] } as never, { execute: async () => [agency] } as never);
          const create = new CreateImprovementProposalUseCase(
            repository,
            undefined,
            { execute: async () => ({ autoApplyImprovementProposals: false }) } as never,
            apply,
            { canAutoApply: async () => true } as never,
            undefined,
            projectScope,
            authority,
          );
          evolution = new MemoryEngineEvolutionService(engines, access, evaluator, create);
          // Bootstrap a candidate from the unconfigured seed; the next evaluation exercises the activated ACP baseline.
          const baseDraft = await engines.createDraft(input, {});
          await engines.updateDraft(input, { draftId: baseDraft.id, expectedRevision: baseDraft.revision, document });
          console.info(`[C22 Kiro] ${scopeType} bootstrap candidate: start`);
          const evaluation = await evolution.evaluate(input, baseDraft.id);
          console.info(`[C22 Kiro] ${scopeType} bootstrap candidate: ${(evaluation.report.candidate as { passed: boolean }).passed ? 'passed' : 'failed'}`);
          report.scopes.push({ scope: scopeType, evaluation });
          expect((evaluation.report.candidate as { passed: boolean }).passed).toBe(true);
          const proposal = await evolution.proposeActivation(input, baseDraft.id);
          expect(proposal.status).toBe('pending');
          await apply.execute(proposal.id);
          const activated = await engines.read(input);
          expect(activated.binding.revision).toBe(active.binding.revision + 1);
          await evolution.apply(await query.execute(proposal.id));
          expect((await engines.read(input)).binding.revision).toBe(activated.binding.revision);
          const next = await engines.createDraft(input, {});
          console.info(`[C22 Kiro] ${scopeType} activated baseline and next candidate: start`);
          const nextEvaluation = await evolution.evaluate(input, next.id);
          console.info(
            `[C22 Kiro] ${scopeType} baseline=${(nextEvaluation.report.baseline as { passed: boolean }).passed} candidate=${(nextEvaluation.report.candidate as { passed: boolean }).passed}`,
          );
          report.scopes.push({ scope: scopeType, evaluation: nextEvaluation, phase: 'baseline-and-candidate' });
          expect((nextEvaluation.report.baseline as { passed: boolean }).passed).toBe(true);
          expect((nextEvaluation.report.candidate as { passed: boolean }).passed).toBe(true);
          const stale = await evolution.proposeActivation(input, next.id);
          const before = await engines.read(input);
          await engines.configure(input, { expectedRevision: before.binding.revision, configuration: { ...before.binding.configuration, maxCandidates: 7 } });
          await expect(apply.execute(stale.id)).rejects.toThrow('changed');
          await db.destroy();
          const reopened = await new DataSource(dbOptions).initialize();
          try {
            expect((await new MemoryEngineStoreService(reopened).read(input)).revision.id).toBe(activated.revision.id);
            expect((await reopened.getRepository(ImprovementProposalEntity).findOneByOrFail({ id: proposal.id })).status).toBe('applied');
          } finally {
            await reopened.destroy();
          }
        } finally {
          if (db.isInitialized) await db.destroy();
        }
      }
      report.passed = true;
    } catch (error) {
      report.error = error instanceof Error ? error.message : 'Unknown';
      throw error;
    } finally {
      await mkdir(dirname(reportPath), { recursive: true });
      await writeFile(reportPath, JSON.stringify(report, null, 2));
      await rm(root, { recursive: true, force: true });
    }
  },
  600000,
);
