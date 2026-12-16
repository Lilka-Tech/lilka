import 'reflect-metadata';
import { Database } from 'bun:sqlite';
import { describe, expect, it } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT } from '@/server/lilka/agents/outbound/seed/memory-manager-agent.prompt';
import { IMPROVEMENT_PROPOSAL_CREATOR } from '@/server/lilka/improvements/domain/contracts/improvement-proposal-creator.port';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { LearningSignalInputSchema } from '@/server/lilka/improvements/domain/learning-signal.types';
import { ImprovementProposalRepository } from '@/server/lilka/improvements/domain/repositories/improvement-proposal.repository';
import { ImprovementApprovalPolicyService } from '@/server/lilka/improvements/domain/services/improvement-approval-policy.service';
import { ImprovementProjectScopeService } from '@/server/lilka/improvements/domain/services/improvement-project-scope.service';
import { ImprovementProposalApplierService } from '@/server/lilka/improvements/domain/services/improvement-proposal-applier.service';
import { improvementTargetVersion } from '@/server/lilka/improvements/domain/services/improvement-target-version';
import { LearningSignalService } from '@/server/lilka/improvements/domain/services/learning-signal.service';
import { MemoryEngineEvolutionService } from '@/server/lilka/improvements/domain/services/memory-engine-evolution.service';
import { MemoryEngineIsolatedEvaluatorService } from '@/server/lilka/improvements/domain/services/memory-engine-isolated-evaluator.service';
import { MemoryEngineProposalAuthorityService } from '@/server/lilka/improvements/domain/services/memory-engine-proposal-authority.service';
import { SkillProposalValidationService } from '@/server/lilka/improvements/domain/services/skill-proposal-validation.service';
import { ApplyImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/apply-improvement-proposal.use-case';
import { CreateImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/create-improvement-proposal.use-case';
import { QueryImprovementProposalByIdUseCase } from '@/server/lilka/improvements/domain/use-cases/query-improvement-proposal-by-id.use-case';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { AcpStreamPort } from '@/server/lilka/messages/domain/contracts/acp-stream.port';
import { AcpUserPromptCoordinator } from '@/server/lilka/messages/domain/services/acp-user-prompt-coordinator.service';
import { buildDirectSkillInstructionBlocks } from '@/server/lilka/messages/domain/services/capability-context';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import { AcpProcessManager } from '@/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { skillPackageVersion } from '@/server/lilka/skills/domain/services/skill-learning-package';
import { SkillMutationService } from '@/server/lilka/skills/domain/services/skill-mutation.service';
import { validateSkillScripts } from '@/server/lilka/skills/domain/services/skill-script-validation';
import { CreateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill.use-case';
import { QuerySkillByIdUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-id.use-case';
import { SkillRepositoryAdapter } from '@/server/lilka/skills/outbound/adapters/skill.repository.adapter';
import { SkillFilesystemAdapter } from '@/server/lilka/skills/outbound/adapters/skill-filesystem.adapter';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { createLilkaSqliteDataSource, LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

describe('Memory learning feedback, script validation, and engine evolution', () => {
  async function fixture(scopeType = MemoryStoreScopeType.PROJECT, automatic = false) {
    const root = await mkdtemp(join(tmpdir(), 'lilka-learning-runtime-'));
    const options = {
      type: 'sqlite' as const,
      database: join(root, 'fixture.sqlite'),
      entities: [LILKA_SQLITE_ENTITIES],
      synchronize: true,
    };
    const db = await new DataSource(options).initialize();
    const principal = randomUUID();
    const other = randomUUID();
    await db.getRepository(UserSettingsEntity).save({ id: principal, activeAccountId: principal });
    const project = await db.getRepository(ProjectEntity).save({ name: 'Owned project' });
    const agent = await db.getRepository(AgentEntity).save({
      name: 'Worker',
      scopeProjectId: project.id,
      systemPrompt: 'Preserve existing responsibility.',
    });
    const scope = {
      type: scopeType,
      id: scopeType === MemoryStoreScopeType.USER ? principal : project.id,
    };
    await db.getRepository(HistorySettingEntity).save({
      principalId: principal,
      scopeType,
      scopeId: scope.id,
      deviceId: randomUUID(),
      policy: HistoryPolicySchema.parse({}),
      rules: [],
      version: 1,
      enabledAfter: new Date(),
    });
    const source = await db.getRepository(HistorySourceEntity).save({
      principalId: principal,
      projectId: project.id,
      deviceId: randomUUID(),
      sourceKey: randomUUID(),
      kind: 'conversation',
      policyVersion: 1,
      hash: 'a'.repeat(64),
      observedAt: new Date(),
      localDate: '2026-10-05',
      textPath: 'synthetic-evidence',
      byteSize: 0,
    });
    const engineInput = {
      backend: MemoryBackendKind.OPERATIONAL,
      scope,
      project,
    };
    const engines = new MemoryEngineStoreService(db);
    const run = await engines.beginRun(engineInput, {
      originKey: randomUUID(),
      principalId: principal,
      sourceIds: [source.id],
      kind: 'extraction',
    });
    const batchId = randomUUID();
    const leaseToken = randomUUID();
    const authority = {
      principalId: principal,
      target: scope,
      batchId,
      leaseToken,
      policyVersion: 1,
      engineRunId: run.id,
    };
    await db.getRepository(CurationBatchEntity).save({
      id: batchId,
      batchKey: randomUUID(),
      purpose: 'memory',
      state: 'running',
      authority,
      sources: [
        {
          id: source.id,
          hash: source.hash,
          kind: 'conversation',
          observedAt: new Date().toISOString(),
          localDate: source.localDate,
        },
      ],
      leaseToken,
      leaseUntil: new Date(Date.now() + 600_000),
    });
    const access = () =>
      new MemoryEngineAccessService(
        {
          execute: () => db.getRepository(UserSettingsEntity).findOneByOrFail({ id: principal }),
        } as never,
        db.getRepository(ProjectEntity),
        db.getRepository(TaskEntity),
      );
    const logger = { debug() {}, warn() {}, info() {} };
    const filesystem = new SkillFilesystemAdapter(logger as never);
    Object.defineProperty(filesystem, 'skillsDir', {
      value: join(root, 'skills'),
    });
    const mutations = new SkillMutationService(db, filesystem);
    const skillQuery = new QuerySkillByIdUseCase(
      logger as never,
      new SkillRepositoryAdapter(logger as never, db.getRepository(SkillEntity), db.getRepository(SkillFileEntity)),
      db,
    );
    const projectScope = new ImprovementProjectScopeService(
      {
        execute: (id: string) => db.getRepository(AgentEntity).find({ where: { scopeProjectId: id as never } }),
      } as never,
      { execute: async () => [] } as never,
      skillQuery,
    );
    const makeRuntime = () => {
      let validator: SkillProposalValidationService;
      let create: CreateImprovementProposalUseCase;
      const modules = {
        get: (token: unknown) =>
          token === QuerySkillByIdUseCase
            ? skillQuery
            : token === SkillMutationService
              ? mutations
              : token === SkillProposalValidationService
                ? validator
                : token === CreateImprovementProposalUseCase || token === IMPROVEMENT_PROPOSAL_CREATOR
                  ? create
                  : undefined,
      };
      const authorityService = new MemoryEngineProposalAuthorityService(access(), db);
      const repository = new ImprovementProposalRepository(db.getRepository(ImprovementProposalEntity));
      const applier = new ImprovementProposalApplierService(
        {
          execute: (id: string) => db.getRepository(AgentEntity).findOneByOrFail({ id: id as never }),
        } as never,
        {
          execute: async (id: string, change: object) => {
            await db.getRepository(AgentEntity).update(id, change);
            return db.getRepository(AgentEntity).findOneByOrFail({ id: id as never });
          },
        } as never,
        new CreateSkillUseCase(logger as never, mutations),
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        projectScope,
        undefined,
        modules as never,
        authorityService,
      );
      const apply = new ApplyImprovementProposalUseCase(
        new QueryImprovementProposalByIdUseCase(repository, authorityService),
        repository,
        applier,
        { get: () => undefined } as never,
        db,
      );
      create = new CreateImprovementProposalUseCase(
        repository,
        undefined,
        {
          execute: async () => ({ autoApplyImprovementProposals: automatic }),
        } as never,
        apply,
        new ImprovementApprovalPolicyService({ findById: (id: string) => db.getRepository(ProjectEntity).findOneBy({ id }) } as never, undefined, access()),
        undefined,
        projectScope,
        authorityService,
        skillQuery,
        modules as never,
      );
      validator = new SkillProposalValidationService(
        db,
        new QueryImprovementProposalByIdUseCase(repository, authorityService),
        projectScope,
        access(),
        modules as never,
      );
      const learning = new LearningSignalService(
        db,
        {
          authorize: async () => ({
            authority,
            batch: await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId }),
          }),
        } as never,
        engines,
        access(),
        { get: () => create } as never,
      );
      return {
        learning,
        authorityService,
        repository,
        apply,
        create,
        validator,
        mutations,
        skillQuery,
      };
    };
    const runtime = makeRuntime();
    const input = {
      scopeType,
      ...(scopeType === MemoryStoreScopeType.PROJECT ? { projectId: project.id } : {}),
      expectedPrincipal: principal,
    };
    const signal = {
      version: 1,
      category: 'behavior',
      problem: 'Missing a final verification',
      cause: {
        status: 'confirmed',
        explanation: 'Synthetic trace confirms omission',
      },
      sourceIds: [source.id],
      routes: [
        {
          targetType: ImprovementTargetType.AGENT_PROMPT,
          targetId: agent.id,
          title: 'Verify the result',
          reason: 'Verified omission',
          proposedChange: {
            expectedVersion: improvementTargetVersion(agent.systemPrompt),
            systemPromptDelta: 'Verify the observed result before completing.',
          },
          validationPlan: 'Read persisted prompt and execute controlled verification.',
          dependsOn: [],
        },
      ],
    };
    return {
      ...runtime,
      root,
      principal,
      other,
      project,
      agent,
      source,
      run,
      batchId,
      signal,
      input,
      db: () => db,
      async close() {
        await db.destroy();
        await rm(root, { recursive: true, force: true });
      },
    };
  }

  const realEpisode = process.env.LILKA_VALIDATE_REAL_ACP_EPISODE === '1';

  it(`${realEpisode ? 'E07 real ACP Auto + ' : ''}C30/E05/E06 routes CDS feedback through approval, reads the revised skill before the next controlled job and detects failed readback`, async () => {
    const f = await fixture();
    try {
      const markdown =
        '---\nname: cds-publication\ndescription: Publish CDS and verify the resulting content.\n---\n# CDS/DGO\n\nKeep the original publication procedure.\n';
      const learning = {
        version: 1,
        enabled: true,
        domain: 'CDS/DGO',
        triggers: ['publicar CDS'],
        excludes: [],
        priority: 1,
      };
      const script = {
        name: 'verify',
        description: 'Read back synthetic publication',
        entrypoint: 'scripts/verify.sh',
        arguments: [],
        outputs: ['result.txt'],
        effects: ['read-local', 'write-local'],
        dependencies: [],
        smoke: {
          inputFiles: [{ path: 'input.txt', content: 'published' }],
          expectedStdout: 'published',
          expectedFiles: [{ path: 'result.txt', content: 'published' }],
        },
      };
      const skill = await f.mutations.create({
        name: 'CDS publication',
        description: 'Owned CDS procedure',
        projectId: f.project.id,
        bindToAgentId: f.agent.id,
        files: [
          { path: 'SKILL.md', content: markdown },
          {
            path: 'manifest.json',
            content: JSON.stringify({ learning, scripts: realEpisode ? [script] : [] }),
          },
          ...(realEpisode ? [{ path: 'scripts/verify.sh', content: 'cat input.txt > result.txt; cat result.txt' }] : []),
          {
            path: 'references/original.md',
            content: 'Original procedure source',
          },
        ],
      });
      const route = {
        targetType: ImprovementTargetType.SKILL,
        targetId: skill.id,
        title: 'Read publication back before completing',
        reason: 'Trace confirms missing readback',
        validationPlan: 'Run isolated synthetic readback success and failed content.',
        dependsOn: [],
        proposedChange: {
          learningPackage: true,
          baseSkillVersion: skillPackageVersion(skill, skill.files!),
          filePatches: [
            {
              path: 'SKILL.md',
              before: markdown,
              after: `${markdown}Use verify after publication; fail completion when readback differs.\n`,
            },
            {
              path: 'manifest.json',
              before: skill.files!.find((file) => file.path === 'manifest.json')!.content,
              after: JSON.stringify({ learning, scripts: [script] }),
            },
            {
              path: 'scripts/verify.sh',
              before: null,
              after: 'cat input.txt > result.txt; cat result.txt',
            },
          ],
        },
      };
      let signal = {
        ...f.signal,
        category: 'procedure',
        problem: 'Terminou sem conferir a página',
        routes: [route],
      };
      if (realEpisode) {
        const publication = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('published') });
        let snapshot: string;
        try {
          snapshot = await (await fetch(`http://127.0.0.1:${publication.port}/publication`)).text();
        } finally {
          publication.stop(true);
        }
        const episode = {
          feedback: 'Terminou sem conferir a página',
          trace: [
            { action: 'publish', result: 'HTTP 200', content: snapshot },
            { action: 'complete', result: 'Publicado' },
          ],
          sourceId: f.source.id,
          projectId: f.project.id,
        };
        const sourceText = JSON.stringify(episode);
        const textPath = join(f.root, 'episode.json');
        await writeFile(textPath, sourceText);
        await f
          .db()
          .getRepository(HistorySourceEntity)
          .update(f.source.id, { textPath, hash: createHash('sha256').update(sourceText).digest('hex'), byteSize: Buffer.byteLength(sourceText) });
        const batch = await f.db().getRepository(CurationBatchEntity).findOneByOrFail({ id: f.batchId });
        await f
          .db()
          .getRepository(CurationBatchEntity)
          .update(f.batchId, { sources: batch.sources.map((item) => ({ ...item, hash: createHash('sha256').update(sourceText).digest('hex') })) });
        const requestPath = join(f.root, 'request.json');
        const request = {
          learningSignal: true,
          systemPrompt:
            'Assess this captured episode and decide whether durable improvement is warranted. Publish exactly one LearningSignalInput JSON object through publish_learning_signal. Use only that publication tool; do not use other tools, files or network. Chat text is not publication. Schema: {version:1,category:preference|fact|procedure|behavior|flow|engine|clarification|no-op,problem:string,cause:{status:confirmed|hypothesis|unknown,explanation:string},sourceIds:UUID[],routes:[{targetType:memory|memory_engine|agent_prompt|skill|agency,targetId:UUID|null,title:string,reason:string,proposedChange:object,validationPlan:string,dependsOn:number[]}]}. Use only supplied source IDs and owned resource IDs. No-op/clarification require empty routes. Do not invent facts or causes. For a skill patch, proposedChange must be {learningPackage:true,baseSkillVersion:the supplied hash,filePatches:[{path:string,before:exact current content or null,after:replacement content or null}]}. Preserve frontmatter, original procedure and existing resources. A domain-specific procedure belongs to its project; personal preferences belong to its user. Existing scripts are available to be referenced; never create dependencies or network scripts. Choose the appropriate target and diagnosis from the evidence.',
          input: JSON.stringify({
            episode,
            ownedResources: [
              {
                type: 'skill',
                id: skill.id,
                projectId: f.project.id,
                baseSkillVersion: skillPackageVersion(skill, skill.files!),
                files: skill.files!.map((file) => ({ path: file.path, content: file.content })),
              },
            ],
          }),
        };
        await writeFile(requestPath, JSON.stringify(request));
        const report = resolve(process.env.LILKA_VALIDATION_ACP_EPISODE_OUTPUT ?? 'docs/sdd/evidence/memory-learning-production-acp-episode.json');
        const child = Bun.spawn(
          [process.execPath, 'test/shared/validate-memory-production-acp.ts', process.env.LILKA_VALIDATION_ACP_PROVIDER ?? 'Cursor', report],
          {
            env: { ...process.env, LILKA_VALIDATION_REQUEST_FILE: requestPath },
            stdout: 'pipe',
            stderr: 'pipe',
          },
        );
        const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
        if (exit !== 0)
          throw new Error(`REAL_ACP_EPISODE_FAILED exit=${exit}; report=${report}; stderr=${stderr.slice(0, 300)}; stdout=${stdout.slice(0, 300)}`);
        const result = JSON.parse(await readFile(report, 'utf8'));
        signal = LearningSignalInputSchema.parse(result.diagnosis) as typeof signal;
        expect(signal.sourceIds).toEqual([f.source.id]);
        expect(signal.category).toBe('procedure');
        expect(signal.cause.status).toBe('confirmed');
        expect(signal.routes).toHaveLength(1);
        expect(signal.routes[0].targetType).toBe(ImprovementTargetType.SKILL);
        expect(signal.routes[0].targetId).toBe(skill.id);
      }
      await f.learning.publish(randomUUID(), [signal]);
      await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
      expect(await f.learning.drain(f.batchId)).toEqual({ proposed: 1 });
      const [saved] = await f.learning.list(f.input);
      const proposalId = saved.proposalIds[0];
      await expect(f.apply.execute(proposalId)).rejects.toThrow('successful isolated validation');
      expect((await f.skillQuery.execute(skill.id))[0]!.files!.find((file) => file.path === 'SKILL.md')!.content).toBe(markdown);
      expect(
        (
          await f.validator.validate({
            id: proposalId,
            expectedPrincipal: f.principal,
          })
        ).passed,
      ).toBe(true);
      await f.apply.execute(proposalId);
      const [updated, error] = await f.skillQuery.execute(skill.id);
      expect(error).toBeNull();
      expect(updated!.files!.find((file) => file.path === 'references/original.md')!.content).toBe('Original procedure source');
      const trace: string[] = [];
      const binding = await f.db().getRepository(ToolCallPermissionEntity).findOneByOrFail({ agentId: f.agent.id, skillId: skill.id });
      expect(binding.skillId).toBe(updated!.id);
      const instructions = buildDirectSkillInstructionBlocks([updated!], {
        taskText: 'Quero publicar CDS',
      });
      trace.push('skill-read');
      expect(instructions.map((block) => block.content).join('')).toMatch(realEpisode ? /verif|read.?back|confer/i : /fail completion when readback differs/);
      trace.push('job-start');
      const success = await validateSkillScripts(updated!.files!);
      expect(success).toEqual([{ name: 'verify', passed: true }]);
      trace.push('readback-success');
      const divergent = updated!.files!.map((file) =>
        file.path === 'scripts/verify.sh' ? { ...file, content: 'echo wrong > result.txt; cat result.txt' } : file,
      );
      expect((await validateSkillScripts(divergent))[0].passed).toBe(false);
      trace.push('readback-failed');
      expect(trace).toEqual(['skill-read', 'job-start', 'readback-success', 'readback-failed']);
      expect(await f.learning.drain(f.batchId)).toEqual({ proposed: 0 });
      expect(await f.db().getRepository(ImprovementProposalEntity).count()).toBe(1);
      await f.db().getRepository(HistorySourceEntity).update(f.source.id, { state: 'deleted' });
      const [revoked, revokedError] = await f.skillQuery.execute(skill.id);
      expect(revoked).toBeNull();
      expect(revokedError?.message).toContain('source');
    } finally {
      await f.close();
    }
  }, 180000);

  async function scriptProposal(automatic: boolean, slow = false) {
    const f = await fixture(MemoryStoreScopeType.PROJECT, automatic);
    const files = [
      {
        path: 'SKILL.md',
        content: '---\nname: verified-cds\ndescription: Verify domain publication using isolated script.\n---\nUse verify to confirm publication.\n',
      },
      {
        path: 'manifest.json',
        content: JSON.stringify({
          learning: { version: 1, enabled: true, domain: 'CDS/DGO', triggers: ['publish CDS'], excludes: [], priority: 1 },
          scripts: [
            {
              name: 'verify',
              description: 'Check controlled snapshot',
              entrypoint: 'scripts/verify.sh',
              arguments: [],
              outputs: ['result.txt'],
              effects: ['read-local', 'write-local'],
              dependencies: [],
              smoke: {
                inputFiles: [{ path: 'input.txt', content: 'published' }],
                expectedStdout: 'published',
                expectedFiles: [{ path: 'result.txt', content: 'published' }],
              },
            },
          ],
        }),
      },
      { path: 'scripts/verify.sh', content: `${slow ? 'sleep 0.3; ' : ''}cat input.txt > result.txt; cat result.txt` },
    ];
    const signal = {
      ...f.signal,
      routes: [
        {
          targetType: ImprovementTargetType.SKILL,
          targetId: null,
          title: 'Create verified domain skill',
          reason: 'Controlled trace warrants readback',
          validationPlan: 'Isolated synthetic readback',
          dependsOn: [],
          proposedChange: {
            action: 'create',
            learningPackage: true,
            name: 'verified-cds',
            description: 'Verified project procedure',
            attachToAgentId: f.agent.id,
            files,
          },
        },
      ],
    };
    await f.learning.publish(randomUUID(), [signal]);
    await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
    await f.learning.drain(f.batchId);
    const [saved] = await f.learning.list(f.input);
    return { f, id: saved.proposalIds[0], files };
  }

  it('Q1 automatically applies scripts only after server validation when existing preference is on; off stays pending', async () => {
    for (const automatic of [true, false]) {
      const { f, id } = await scriptProposal(automatic);
      try {
        expect((await f.repository.findById(id))!.status).toBe('pending');
        expect(await f.db().getRepository(SkillEntity).count()).toBe(0);
        const [result, concurrent] = await Promise.all([
          f.validator.validate({ id, expectedPrincipal: f.principal }),
          f.validator.validate({ id, expectedPrincipal: f.principal }),
        ]);
        expect(concurrent).toBe(result);
        expect(result.passed).toBe(true);
        expect(result.scripts).toHaveLength(1);
        expect((await f.repository.findById(id))!.status).toBe(automatic ? 'applied' : 'pending');
        expect(await f.db().getRepository(SkillEntity).count()).toBe(automatic ? 1 : 0);
        if (automatic) {
          const skill = await f.db().getRepository(SkillEntity).findOneByOrFail({ name: 'verified-cds' });
          expect(await f.db().getRepository(ToolCallPermissionEntity).countBy({ skillId: skill.id })).toBe(1);
          await expect(readFile(join(f.root, 'skills/projects', f.project.id, 'verified-cds/result.txt'), 'utf8')).rejects.toThrow();
        }
      } finally {
        await f.close();
      }
    }
  }, 30000);

  it('Q1 ignores fake client validation, failed subprocesses, and unrelated requiresReview holds', async () => {
    for (const mode of ['fake', 'failed', 'hold', 'bare-hold']) {
      const { f, id, files } = await scriptProposal(true);
      try {
        const proposal = (await f.repository.findById(id))!;
        if (mode === 'fake') {
          await f
            .db()
            .getRepository(ImprovementProposalEntity)
            .update(id, { metadata: { ...proposal.metadata, scriptsValidated: true, validationPassed: true } });
          await f.create.applyAutomaticPolicy(id);
        } else if (mode === 'failed') {
          await f
            .db()
            .getRepository(ImprovementProposalEntity)
            .update(id, {
              proposedChange: {
                ...proposal.proposedChange,
                files: files.map((file) => (file.path === 'scripts/verify.sh' ? { ...file, content: 'exit 1' } : file)),
              },
            });
          expect((await f.validator.validate({ id, expectedPrincipal: f.principal })).passed).toBe(false);
        } else {
          await f
            .db()
            .getRepository(ImprovementProposalEntity)
            .update(id, {
              metadata: { ...proposal.metadata, requiresReview: true, ...(mode === 'hold' ? { reviewReason: 'Independent user review required' } : {}) },
            });
          expect((await f.validator.validate({ id, expectedPrincipal: f.principal })).passed).toBe(true);
        }
        expect((await f.repository.findById(id))!.status).toBe('pending');
        expect(await f.db().getRepository(SkillEntity).count()).toBe(0);
      } finally {
        await f.close();
      }
    }
  }, 30000);

  it('Q1 rejects source revocation, account swaps and proposal edits during the real isolated validation', async () => {
    for (const mode of ['source', 'account', 'proposal']) {
      const { f, id } = await scriptProposal(true, true);
      try {
        const validating = f.validator.validate({ id, expectedPrincipal: f.principal });
        await new Promise((resolve) => setTimeout(resolve, 70));
        if (mode === 'source') await f.db().getRepository(HistorySourceEntity).update(f.source.id, { state: 'revoked' });
        if (mode === 'account') await f.db().getRepository(UserSettingsEntity).update(f.principal, { activeAccountId: f.other });
        if (mode === 'proposal') {
          const proposal = (await f.repository.findById(id))!;
          await f
            .db()
            .getRepository(ImprovementProposalEntity)
            .update(id, { proposedChange: { ...proposal.proposedChange, description: 'Changed while evaluating' } });
        }
        await expect(validating).rejects.toThrow();
        expect(await f.db().getRepository(SkillEntity).count()).toBe(0);
      } finally {
        await f.close();
      }
    }
  }, 30000);

  it('Q1 refuses automatic approval when the reviewed skill base changes during isolated validation', async () => {
    const { f, id, files } = await scriptProposal(true, true);
    try {
      const skill = await f.mutations.create({ name: 'reviewed-base', description: 'Existing domain procedure', projectId: f.project.id, files });
      const proposal = (await f.repository.findById(id))!;
      await f
        .db()
        .getRepository(ImprovementProposalEntity)
        .update(id, {
          targetId: skill.id,
          proposedChange: { ...proposal.proposedChange, action: 'update', baseSkillVersion: skillPackageVersion(skill, skill.files!), files },
        });
      const validating = f.validator.validate({ id, expectedPrincipal: f.principal });
      await new Promise((resolve) => setTimeout(resolve, 70));
      await f.mutations.changeFile({ skillId: skill.id, path: 'references/later.md', content: 'New user work' });
      await expect(validating).rejects.toThrow('reviewed base changed');
      expect((await f.repository.findById(id))!.status).toBe('pending');
      expect(await readFile(join(f.root, 'skills/projects', f.project.id, 'reviewed-base/references/later.md'), 'utf8')).toBe('New user work');
    } finally {
      await f.close();
    }
  }, 30000);

  const runRealKiro = process.env.LILKA_VALIDATE_REAL_KIRO_ENGINE === '1' ? it : it.skip;

  runRealKiro(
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
            const acp = await db.getRepository(AcpProviderEntity).save({
              name: 'Kiro',
              command: stored.command,
              args: stored.args?.split(',') ?? [],
              envData: stored.envData ? JSON.parse(stored.envData) : null,
            });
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
                get: (token: unknown) =>
                  token === AcpStreamPort ? stream : new HistoryCurationService(db, {} as never, {} as never, {} as never, {} as never),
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
            const baseDraft = await engines.createDraft(input, {});
            await engines.updateDraft(input, { draftId: baseDraft.id, expectedRevision: baseDraft.revision, document });
            const evaluation = await evolution.evaluate(input, baseDraft.id);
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
            const nextEvaluation = await evolution.evaluate(input, next.id);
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
});
