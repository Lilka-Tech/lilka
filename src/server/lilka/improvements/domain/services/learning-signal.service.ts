import { createHash, randomUUID } from 'node:crypto';
import { ConflictException, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { IMPROVEMENT_PROPOSAL_CREATOR, type ImprovementProposalCreator } from '@/server/lilka/improvements/domain/contracts/improvement-proposal-creator.port';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { CurationSourceAccessService } from '@/server/lilka/memories/domain/services/curation-source-access.service';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { assertProvenanceSourceSnapshot } from '@/server/lilka/memories/domain/services/provenance-source-snapshot';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { skillPackageVersion } from '@/server/lilka/skills/domain/services/skill-learning-package';
import { assertSkillMemorySources } from '@/server/lilka/skills/domain/services/skill-memory-source-guard';
import { assertSafeLearningPayload } from '@/server/shared/helpers/learning-payload-safety.helper';
import { runSerializedTransaction, serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { type LearningSignal, LearningSignalInputSchema } from '../learning-signal.types';
import { agencyImprovementVersion, improvementTargetVersion } from './improvement-target-version';
import { LearningEngineSuggestionService } from './learning-engine-suggestion.service';
import { assertSharedProjectTargets, sharedConversationProject } from './learning-shared-conversation-scope';

@Injectable()
export class LearningSignalService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private stopped = false;
  private replaying = false;
  private readonly logger = new Logger(LearningSignalService.name);
  private replayStatus = { lastAttemptAt: null as string | null, lastSuccessAt: null as string | null, lastErrorCode: null as string | null };
  private async observedReplay() {
    this.replayStatus.lastAttemptAt = new Date().toISOString();
    try {
      await this.replayCompleted();
      this.replayStatus.lastSuccessAt = new Date().toISOString();
      this.replayStatus.lastErrorCode = null;
    } catch {
      this.replayStatus.lastErrorCode = 'LEARNING_REPLAY_FAILED';
      this.logger.warn('LEARNING_REPLAY_FAILED: durable pending signals remain available for retry');
    }
  }
  private readonly draining = new Set<string>();
  private initialized?: Promise<void>;
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly sources: CurationSourceAccessService,
    private readonly engines: MemoryEngineStoreService,
    private readonly access: MemoryEngineAccessService,
    private readonly modules: ModuleRef,
  ) {}
  async onModuleInit() {
    await this.initialize();
    this.timer = setInterval(() => {
      void this.observedReplay();
    }, 60_000);
    this.timer.unref();
    // Start after the other module initializers have registered executors.
    setImmediate(() => {
      if (!this.stopped) void this.observedReplay();
    });
  }
  onModuleDestroy() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
  }
  async replayCompleted() {
    if (this.replaying || this.stopped) return;
    this.replaying = true;
    try {
      await this.initialize();
      const rows = await this.db.query(
        "SELECT DISTINCT batch_id FROM learning_signals WHERE json_extract(payload,'$.state') IN ('pending','failed') AND COALESCE(json_extract(payload,'$.attempts'),0)<3 LIMIT 100",
      );
      for (const row of rows) {
        if (this.stopped) break;
        await this.drain(row.batch_id);
      }
    } finally {
      this.replaying = false;
    }
  }
  initialize() {
    this.initialized ??= runSerializedTransaction(this.db, async (manager) => {
      await manager.query(
        'CREATE TABLE IF NOT EXISTS learning_signals (id TEXT PRIMARY KEY, batch_id TEXT NOT NULL, fingerprint TEXT NOT NULL, payload TEXT NOT NULL, UNIQUE(batch_id,fingerprint))',
      );
      await manager.query(
        'CREATE TABLE IF NOT EXISTS learning_engine_suggestions (id TEXT PRIMARY KEY, digest TEXT NOT NULL, state TEXT NOT NULL, payload TEXT NOT NULL)',
      );
      await manager.query('CREATE TABLE IF NOT EXISTS learning_signal_publications (batch_id TEXT PRIMARY KEY, digest TEXT NOT NULL)');
    });
    return this.initialized;
  }
  /** Resource instructions are context data, never supporting evidence or permissions. */
  async resources(input: { scopeType: MemoryStoreScopeType; projectId?: string; expectedPrincipal?: string; sourceIds?: string[] }) {
    const target = await this.access.resolve(input, 'suggest');
    if (target.scope.type === MemoryStoreScopeType.USER) {
      const engine = await this.engines.read(target);
      const resource = {
        targetType: 'memory_engine',
        targetId: engine.definition.id,
        name: engine.definition.name,
        expectedBindingRevision: engine.binding.revision,
        document: engine.revision.document,
      };
      assertSafeLearningPayload(resource);
      await this.access.resolve({ ...input, expectedPrincipal: target.principalId }, 'suggest');
      const canonicalProject =
        target.principalId && input.sourceIds?.length ? await sharedConversationProject(this.db.manager, target.principalId, input.sourceIds) : null;
      if (canonicalProject) {
        const catalog = await this.resources({ scopeType: MemoryStoreScopeType.PROJECT, projectId: canonicalProject, expectedPrincipal: target.principalId });
        let bytes = Buffer.byteLength(JSON.stringify(resource));
        let omitted = false;
        const ownedResources = catalog.resources
          .filter((candidate) => candidate.targetType !== 'memory_engine')
          .filter((candidate) => {
            const size = Buffer.byteLength(JSON.stringify(candidate));
            if (bytes + size > 50_000) {
              omitted = true;
              return false;
            }
            bytes += size;
            return true;
          });
        return { resources: [resource, ...ownedResources], complete: catalog.complete && !omitted, private: true, projectContextId: canonicalProject };
      }
      return { resources: [resource], complete: true, private: true };
    }
    const [agents, agencies, skills] = await Promise.all([
      this.db.getRepository(AgentEntity).find({ where: { scopeProjectId: target.scope.id as never } }),
      this.db.getRepository(AgencyEntity).find({ where: { projectId: target.scope.id as never }, relations: { steps: true } }),
      this.db.getRepository(SkillEntity).find({ where: { originProjectId: target.scope.id }, relations: { files: true } }),
    ]);
    const allowedSkills: SkillEntity[] = [];
    for (const skill of skills) {
      try {
        await assertSkillMemorySources(this.db, skill.id);
        allowedSkills.push(skill);
      } catch {
        /* Revoked evidence is excluded from instruction context. */
      }
    }
    const engine = await this.engines.read(target);
    const values = [
      {
        targetType: 'memory_engine',
        targetId: engine.definition.id,
        name: engine.definition.name,
        expectedBindingRevision: engine.binding.revision,
        document: engine.revision.document,
      },
      ...agents.map((agent) => ({
        targetType: 'agent_prompt',
        targetId: agent.id,
        name: agent.name,
        expectedVersion: improvementTargetVersion(agent.systemPrompt ?? ''),
        instructions: agent.systemPrompt,
      })),
      ...agencies.map((agency) => ({
        targetType: 'agency',
        targetId: agency.id,
        name: agency.name,
        expectedVersion: agencyImprovementVersion(agency),
        entryStepId: agency.entryStepId,
        instructions: agency.description,
        steps: agency.steps.map((step) => ({
          id: step.id,
          name: step.name,
          agentId: step.agentId,
          description: step.description,
          allowedNextStepIds: step.allowedNextStepIds,
        })),
      })),
      ...allowedSkills.map((skill) => ({
        targetType: 'skill',
        targetId: skill.id,
        name: skill.name,
        description: skill.description,
        baseSkillVersion: skillPackageVersion(skill, skill.files ?? []),
        files: (skill.files ?? []).map((file) => ({ path: file.path, content: file.content })),
      })),
    ];
    const resources: typeof values = [];
    let bytes = 0;
    for (const resource of values) {
      try {
        assertSafeLearningPayload(resource);
      } catch {
        continue;
      }
      const size = Buffer.byteLength(JSON.stringify(resource));
      if (bytes + size > 50_000) continue;
      bytes += size;
      resources.push(resource);
    }
    await this.access.resolve({ ...input, expectedPrincipal: target.principalId }, 'suggest');
    return { resources, complete: resources.length === values.length, omitted: values.length - resources.length, byteBudget: 50_000 };
  }
  async publish(taskId: string, submitted: unknown[]) {
    await this.initialize();
    if (submitted.length > 30 || Buffer.byteLength(JSON.stringify(submitted)) > 100_000) throw new Error('LEARNING_SIGNAL_BUDGET_EXCEEDED');
    assertSafeLearningPayload(submitted);
    const inputs = submitted.map((value) => LearningSignalInputSchema.parse(value));
    const { authority, batch } = await this.sources.authorize(taskId);
    if (batch.purpose !== 'memory' || !authority.engineRunId || authority.reassessment) throw new Error('LEARNING_REQUIRES_EXTRACTION');
    const engineInput = await this.access.resolve(
      {
        scopeType: authority.target.type as MemoryStoreScopeType,
        ...(authority.target.type === 'project' ? { projectId: authority.target.id } : {}),
        expectedPrincipal: authority.principalId,
      },
      'suggest',
    );
    const run = await this.engines.readRun(engineInput, authority.engineRunId);
    if (!run || !run.snapshot.configuration.enabled || run.principalId !== authority.principalId) throw new Error('LEARNING_ENGINE_UNAVAILABLE');
    const digest = createHash('sha256').update(JSON.stringify(inputs)).digest('hex');
    return runSerializedTransaction(this.db, async (manager) => {
      const [published] = await manager.query('SELECT digest FROM learning_signal_publications WHERE batch_id=?', [batch.id]);
      if (published && published.digest !== digest) throw new Error('LEARNING_PUBLICATION_CHANGED');
      const records: LearningSignal[] = [];
      for (const input of inputs) {
        await assertProvenanceSourceSnapshot(manager, authority, input.sourceIds);
        const sourceHashes = Object.fromEntries(
          input.sourceIds.map((id) => {
            const reference = batch.sources.find((source) => source.id === id);
            if (!reference) throw new Error('LEARNING_SOURCE_REVOKED');
            return [id, reference.hash];
          }),
        );
        let effectiveScope = authority.target;
        let sharedConversationProjectId: string | undefined;
        if (
          authority.target.type === 'user' &&
          input.routes.length > 0 &&
          input.routes.every((route) => ['skill', 'agency', 'agent_prompt'].includes(route.targetType))
        ) {
          const canonicalProject = await sharedConversationProject(manager, authority.principalId, input.sourceIds);
          if (canonicalProject) {
            await this.access.resolve(
              { scopeType: MemoryStoreScopeType.PROJECT, projectId: canonicalProject, expectedPrincipal: authority.principalId },
              'suggest',
            );
            await assertSharedProjectTargets(manager, input, canonicalProject);
            effectiveScope = { type: MemoryStoreScopeType.PROJECT, id: canonicalProject };
            sharedConversationProjectId = canonicalProject;
          }
        }
        const fingerprint = createHash('sha256').update(JSON.stringify({ input, sourceHashes })).digest('hex');
        const [existing] = await manager.query(
          "SELECT payload FROM learning_signals WHERE fingerprint=? AND json_extract(payload,'$.principalId')=? AND json_extract(payload,'$.scope.type')=? AND json_extract(payload,'$.scope.id')=? ORDER BY id LIMIT 1",
          [fingerprint, authority.principalId, effectiveScope.type, effectiveScope.id],
        );
        if (existing) {
          records.push(JSON.parse(existing.payload));
          continue;
        }
        const record: LearningSignal = {
          id: randomUUID(),
          version: 1,
          batchId: batch.id,
          runId: run.id,
          principalId: authority.principalId,
          scope: effectiveScope,
          ...(sharedConversationProjectId ? { sharedConversationProjectId, extractionScope: authority.target } : {}),
          episodeKey: run.originRunId ?? `batch:${batch.id}`,
          engineRevision: run.bindingRevision,
          sourceHashes,
          fingerprint,
          input,
          state:
            input.category === 'no-op'
              ? 'no-op'
              : input.cause.status !== 'confirmed' ||
                  input.category === 'clarification' ||
                  (effectiveScope.type === 'user' && input.routes.some((route) => !['memory_engine', 'memory'].includes(route.targetType)))
                ? 'awaiting-resolution'
                : 'pending',
          proposalIds: [],
          errorCode: null,
          createdAt: new Date().toISOString(),
        };
        await manager.query('INSERT INTO learning_signals VALUES (?,?,?,?)', [record.id, batch.id, fingerprint, JSON.stringify(record)]);
        records.push(record);
      }
      await manager.query('INSERT OR IGNORE INTO learning_signal_publications VALUES (?,?)', [batch.id, digest]);
      return { signals: records.map(({ id, state }) => ({ id, state })) };
    });
  }
  async list(input: { scopeType: MemoryStoreScopeType; projectId?: string; expectedPrincipal?: string }) {
    await this.initialize();
    const target = await this.access.resolve(input);
    const rows = await this.db.query(
      "SELECT payload FROM learning_signals WHERE json_extract(payload,'$.scope.type')=? AND json_extract(payload,'$.scope.id')=? ORDER BY id DESC LIMIT 100",
      [target.scope.type, target.scope.id],
    );
    await this.access.resolve({ ...input, expectedPrincipal: target.principalId });
    return Promise.all(rows.map((row: { payload: string }) => this.withExecution(JSON.parse(row.payload) as LearningSignal)));
  }
  private async withExecution(signal: LearningSignal) {
    const [job] = await this.db.query('SELECT state,payload FROM learning_engine_suggestions WHERE id LIKE ? ORDER BY id DESC LIMIT 1', [
      `learning:${signal.id}:%`,
    ]);
    if (!job) return signal;
    const payload = JSON.parse(job.payload);
    const startedAt = payload.startedAt ?? signal.createdAt;
    return {
      ...signal,
      engineExecution: {
        state: job.state,
        draftId: payload.draftId,
        startedAt,
        finishedAt: payload.finishedAt ?? null,
        durationMs: payload.durationMs ?? Math.max(0, Date.now() - Date.parse(startedAt)),
        errorCode: payload.errorCode ?? null,
      },
    };
  }
  async status(input: { scopeType: MemoryStoreScopeType; projectId?: string; expectedPrincipal?: string }) {
    await this.initialize();
    const target = await this.access.resolve(input);
    const [counts] = await this.db.query(
      `SELECT SUM(json_extract(payload,'$.state')='pending') queued, SUM(json_extract(payload,'$.state')='failed') failed,
      MIN(CASE WHEN json_extract(payload,'$.state')='pending' THEN json_extract(payload,'$.createdAt') END) oldestQueuedAt FROM learning_signals WHERE json_extract(payload,'$.scope.type')=? AND json_extract(payload,'$.scope.id')=?`,
      [target.scope.type, target.scope.id],
    );
    const [jobs] = await this.db.query(
      `SELECT COUNT(*) running FROM learning_engine_suggestions j JOIN learning_signals s ON j.id LIKE 'learning:' || s.id || ':%'
      WHERE j.state='running' AND json_extract(s.payload,'$.scope.type')=? AND json_extract(s.payload,'$.scope.id')=?`,
      [target.scope.type, target.scope.id],
    );
    await this.access.resolve({ ...input, expectedPrincipal: target.principalId });
    return {
      queued: Number(counts.queued ?? 0),
      running: Number(jobs.running),
      failed: Number(counts.failed ?? 0),
      oldestQueuedAt: counts.oldestQueuedAt ?? null,
      replay: { ...this.replayStatus },
    };
  }
  /** A completed batch is the checkpoint; failed/partial extraction never creates proposals. */
  async drain(batchId: string) {
    if (this.draining.has(batchId) || this.stopped) return { proposed: 0 };
    this.draining.add(batchId);
    try {
      return await this.drainOnce(batchId);
    } finally {
      this.draining.delete(batchId);
    }
  }
  private async drainOnce(batchId: string) {
    await this.initialize();
    const batch = await this.db.getRepository(CurationBatchEntity).findOneBy({ id: batchId });
    if (!batch || batch.state !== 'completed') return { proposed: 0 };
    const rows = await this.db.query('SELECT payload FROM learning_signals WHERE batch_id=? ORDER BY id', [batchId]);
    let proposed = 0;
    for (const row of rows) {
      const signal = JSON.parse(row.payload) as LearningSignal;
      if ((signal.state !== 'pending' && signal.state !== 'failed') || (signal.attempts ?? 0) >= 3) continue;
      signal.attempts = (signal.attempts ?? 0) + 1;
      await this.save(signal);
      try {
        assertSafeLearningPayload(signal.input);
        const engineInput = await this.access.resolve(
          {
            scopeType: signal.scope.type as MemoryStoreScopeType,
            ...(signal.scope.type === 'project' ? { projectId: signal.scope.id } : {}),
            expectedPrincipal: signal.principalId,
          },
          'suggest',
        );
        const extractionInput = signal.extractionScope
          ? await this.access.resolve(
              {
                scopeType: signal.extractionScope.type as MemoryStoreScopeType,
                ...(signal.extractionScope.type === 'project' ? { projectId: signal.extractionScope.id } : {}),
                expectedPrincipal: signal.principalId,
              },
              'suggest',
            )
          : engineInput;
        const run = await this.engines.readRun(extractionInput, signal.runId);
        const engine = await this.engines.read(engineInput);
        const extractionEngine = signal.extractionScope ? await this.engines.read(extractionInput) : engine;
        if (!run || !engine.binding.configuration.enabled || !extractionEngine.binding.configuration.enabled) throw new Error('LEARNING_ENGINE_DISABLED');
        await this.access.resolve(
          {
            scopeType: signal.scope.type as MemoryStoreScopeType,
            ...(signal.scope.type === 'project' ? { projectId: signal.scope.id } : {}),
            expectedPrincipal: signal.principalId,
          },
          'suggest',
        );
        for (const [id, hash] of Object.entries(signal.sourceHashes)) {
          const source = await this.db.getRepository(HistorySourceEntity).findOneBy({ id, principalId: signal.principalId, state: 'available' });
          if (!source || source.hash !== hash || (signal.scope.type === 'project' && source.projectId !== signal.scope.id))
            throw new Error('LEARNING_SOURCE_REVOKED');
        }
        if (signal.sharedConversationProjectId) {
          if (
            signal.scope.type !== 'project' ||
            signal.scope.id !== signal.sharedConversationProjectId ||
            (await sharedConversationProject(this.db.manager, signal.principalId, signal.input.sourceIds)) !== signal.scope.id
          )
            throw new Error('LEARNING_SHARED_CONVERSATION_CHANGED');
          await assertSharedProjectTargets(this.db.manager, signal.input, signal.scope.id);
        }
        // Personal history remains private; canonical project conversation is shared.
        if (signal.scope.type !== 'project' && signal.input.routes.some((route) => !['memory_engine', 'memory'].includes(route.targetType))) {
          signal.state = 'awaiting-resolution';
          await this.save(signal);
          continue;
        }
        for (const [index, route] of signal.input.routes.entries()) {
          if (signal.proposalIds[index]) continue;
          if (route.targetType === 'memory_engine' && route.proposedChange.action === 'revise-engine') {
            const prepared = await this.modules.get(LearningEngineSuggestionService, { strict: false }).prepare(signal, index);
            signal.preparedRoutes ??= {};
            signal.preparedRoutes[String(index)] = prepared;
            await this.save(signal);
          }
          const prepared = signal.preparedRoutes?.[String(index)];
          const proposal = await this.modules.get<ImprovementProposalCreator>(IMPROVEMENT_PROPOSAL_CREATOR, { strict: false }).execute({
            projectId: signal.scope.type === 'project' ? signal.scope.id : null,
            targetType: route.targetType,
            targetId: prepared?.targetId ?? route.targetId,
            title: route.title,
            rationale: route.reason,
            proposedChange: prepared?.proposedChange ?? route.proposedChange,
            validationPlan: route.validationPlan,
            source: 'learning-engine',
            idempotencyKey: `learning:${signal.id}:${index}`,
            metadata: {
              learningSignalId: signal.id,
              learningPrincipalId: signal.principalId,
              learningSourceHashes: signal.sourceHashes,
              requiresReview: false,
              dependentProposalIds: route.dependsOn.map((dependency) => signal.proposalIds[dependency]),
              ...(route.targetType === 'memory_engine' ? { engineOwner: signal.scope } : {}),
              ...(route.targetType === 'memory' ? { memoryOwner: signal.scope } : {}),
              ...(prepared?.metadata ?? {}),
            },
          });
          signal.proposalIds[index] = proposal.id;
          await this.save(signal);
          proposed++;
        }
        signal.state = 'proposed';
        signal.errorCode = null;
        await this.save(signal);
        // The existing preference is checked only after the complete durable
        // proposal group exists. Each applier revalidates sources/CAS/target.
        const creator = this.modules.get<ImprovementProposalCreator>(IMPROVEMENT_PROPOSAL_CREATOR, { strict: false });
        for (const id of signal.proposalIds) await creator.applyAutomaticPolicy(id);
      } catch (error) {
        signal.state = 'failed';
        const message = error instanceof Error ? error.message : '';
        signal.errorCode = [
          'LEARNING_SOURCE_REVOKED',
          'LEARNING_ENGINE_DISABLED',
          'LEARNING_CONTAINS_RECOGNIZED_SECRET',
          'LEARNING_ENGINE_BASE_CHANGED',
          'LEARNING_ENGINE_EVALUATION_FAILED',
          'LEARNING_ENGINE_EVALUATION_INTERRUPTED',
          'LEARNING_ENGINE_EVALUATION_BUSY',
          'LEARNING_ENGINE_TARGET_CHANGED',
          'LEARNING_ENGINE_EXTRACTION_NOT_COMPLETED',
          'LEARNING_ENGINE_SIGNAL_CHANGED',
          'LEARNING_SHARED_CONVERSATION_CHANGED',
          'LEARNING_PROJECT_TARGET_MISMATCH',
        ].includes(message)
          ? message
          : 'LEARNING_ROUTING_REQUIRES_REVIEW';
      }
      await this.save(signal);
    }
    return { proposed };
  }
  async resolve(input: {
    scopeType: MemoryStoreScopeType;
    projectId?: string;
    expectedPrincipal?: string;
    id: string;
    expectedState: LearningSignal['state'];
    resolution: 'retry' | 'dismiss';
  }) {
    await this.initialize();
    const target = await this.access.resolve(input, 'suggest');
    const batchId = await runSerializedTransaction(this.db, async (manager) => {
      const [row] = await manager.query('SELECT payload FROM learning_signals WHERE id=?', [input.id]);
      const signal: LearningSignal | undefined = row ? JSON.parse(row.payload) : undefined;
      if (!signal || signal.scope.type !== target.scope.type || signal.scope.id !== target.scope.id || signal.principalId !== target.principalId)
        throw new ConflictException('Learning signal is not available to this account');
      if (signal.state !== input.expectedState) throw new ConflictException('Learning signal changed; refresh before resolving');
      if (input.resolution === 'retry') {
        if (signal.state !== 'failed') throw new ConflictException('Only failed routing may be retried');
        signal.state = 'pending';
        signal.attempts = 0;
        signal.errorCode = null;
      } else {
        if (signal.state === 'proposed' || signal.state === 'no-op') throw new ConflictException('Signal has already been resolved');
        signal.state = 'no-op';
        signal.errorCode = null;
      }
      await this.access.resolve({ ...input, expectedPrincipal: target.principalId }, 'suggest');
      await manager.query('UPDATE learning_signals SET payload=? WHERE id=?', [JSON.stringify(signal), signal.id]);
      return signal.batchId;
    });
    if (input.resolution === 'retry') {
      const [row] = await this.db.query('SELECT payload FROM learning_signals WHERE id=?', [input.id]);
      const signal: LearningSignal = JSON.parse(row.payload);
      if (signal.input.routes.some((route) => route.targetType === 'memory_engine' && route.proposedChange.action === 'revise-engine'))
        await this.modules.get(LearningEngineSuggestionService, { strict: false }).resetFailed(signal.id);
      await this.drain(batchId);
    }
    await this.access.resolve({ ...input, expectedPrincipal: target.principalId }, 'suggest');
    const [row] = await this.db.query('SELECT payload FROM learning_signals WHERE id=?', [input.id]);
    if (!row) throw new ConflictException('Learning signal no longer available');
    return this.withExecution(JSON.parse(row.payload) as LearningSignal);
  }
  private async save(signal: LearningSignal) {
    await serializeDataSourceWrite(this.db, async () => {
      const [row] = await this.db.query('SELECT payload FROM learning_signals WHERE id=?', [signal.id]);
      if (!row || (JSON.parse(row.payload).state === 'no-op' && signal.state !== 'no-op'))
        throw new ConflictException('Learning signal resolved during execution');
      await this.db.query('UPDATE learning_signals SET payload=? WHERE id=?', [JSON.stringify(signal), signal.id]);
    });
  }
}
