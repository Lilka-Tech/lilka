import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { CloudTaskEntity } from '@/server/api/cloud-tasks/domain/entities/cloud-task.entity';
import { CloudProjectAuthService } from '@/server/api/cloud-tasks/domain/services/cloud-project-auth.service';
import { CloudRevisionTargetService } from '@/server/api/cloud-tasks/domain/services/cloud-revision-target.service';
import { CloudTaskService } from '@/server/api/cloud-tasks/domain/services/cloud-task.service';
import { CLOUD_JOB_SCHEMA_VERSION, type CloudRunState } from '@/server/shared/cloud/cloud-job.contract';
import { canonicalize } from './cloud-manifest';
import { CloudRunQueuePort } from './cloud-ports';
import { CloudMarketplaceAccessContract, CloudQuotaReservationContract } from './contracts/cloud-commerce.contract';
import {
  CloudArtifactEntity,
  CloudDeploymentEntity,
  CloudDeploymentRevisionEntity,
  CloudRunArtifactEntity,
  CloudRunAttemptEntity,
  CloudRunEntity,
  CloudRunEventEntity,
  CloudRunOutboxEntity,
} from './entities/cloud-execution.entity';
import { CloudKillSwitchService } from './services/cloud-kill-switch.service';

@Injectable()
export class TypeOrmCloudControlPlaneService {
  private readonly logger = new Logger(TypeOrmCloudControlPlaneService.name);
  constructor(
    private readonly dataSource: DataSource,
    private readonly quota: CloudQuotaReservationContract,
    private readonly marketplace: CloudMarketplaceAccessContract,
    @InjectRepository(CloudArtifactEntity) private readonly artifacts: Repository<CloudArtifactEntity>,
    @InjectRepository(CloudDeploymentEntity) private readonly deployments: Repository<CloudDeploymentEntity>,
    @InjectRepository(CloudDeploymentRevisionEntity) private readonly revisions: Repository<CloudDeploymentRevisionEntity>,
    @InjectRepository(CloudRunEntity) private readonly runs: Repository<CloudRunEntity>,
    @InjectRepository(CloudRunAttemptEntity) private readonly attempts: Repository<CloudRunAttemptEntity>,
    @InjectRepository(CloudRunEventEntity) private readonly events: Repository<CloudRunEventEntity>,
    @InjectRepository(CloudRunArtifactEntity) private readonly runArtifacts: Repository<CloudRunArtifactEntity>,
    @InjectRepository(CloudTaskEntity) private readonly cloudTasksRepo: Repository<CloudTaskEntity>,
    private readonly killSwitches: CloudKillSwitchService,
    private readonly cloudTasks: CloudTaskService,
    private readonly revisionTargets: CloudRevisionTargetService,
    private readonly runQueue: CloudRunQueuePort,
    private readonly projectAuth: CloudProjectAuthService,
  ) {}

  listDeployments(tenantId: string) {
    return this.deployments.find({ where: { tenantId }, order: { createdAt: 'DESC' } });
  }

  async listRevisions(tenantId: string, deploymentId: string) {
    await this.requireDeployment(tenantId, deploymentId);
    return this.revisions.find({ where: { tenantId, deploymentId }, order: { revision: 'DESC' } });
  }

  createDeployment(tenantId: string, name: string) {
    const normalized = name.trim();
    if (!normalized || normalized.length > 100) throw new BadRequestException('Deployment name must contain 1-100 characters');
    return this.deployments.save(this.deployments.create({ tenantId, name: normalized, status: 'draft', activeRevisionId: null }));
  }

  async updateDeployment(tenantId: string, id: string, input: { name?: string; status?: 'active' | 'inactive' }) {
    const deployment = await this.requireDeployment(tenantId, id);
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name || name.length > 100) throw new BadRequestException('Deployment name must contain 1-100 characters');
      deployment.name = name;
    }
    if (input.status === 'inactive') deployment.status = 'inactive';
    if (input.status === 'active') {
      if (!deployment.activeRevisionId) throw new BadRequestException('Deployment has no active revision');
      deployment.status = 'active';
    }
    return this.deployments.save(deployment);
  }

  async createRevision(
    tenantId: string,
    deploymentId: string,
    input: { artifactDigest: string; policy?: Record<string, unknown>; bindings?: Record<string, string> },
  ) {
    await this.requireDeployment(tenantId, deploymentId);
    const artifact = await this.artifacts.findOneBy({ digest: input.artifactDigest, status: 'approved' });
    if (!artifact || artifact.suspendedAt) throw new BadRequestException('Approved cloud artifact not found');
    const manifest = artifact.manifest as { ref?: unknown; version?: unknown };
    await this.marketplace.requireArtifactAccess(tenantId, {
      ref: typeof manifest.ref === 'string' ? manifest.ref : `digest:${artifact.digest}`,
      version: typeof manifest.version === 'string' ? manifest.version : null,
      digest: artifact.digest,
    });
    const current = await this.revisions.maximum('revision', { deploymentId });
    const targetKind = String((artifact.manifest as { target?: { kind?: unknown } }).target?.kind ?? '');
    if (targetKind !== 'agent' && targetKind !== 'agency') throw new BadRequestException('Artifact target is invalid');
    return this.revisions.save(
      this.revisions.create({
        deploymentId,
        tenantId,
        revision: Number(current ?? 0) + 1,
        artifactDigest: artifact.digest,
        targetKind,
        policy: input.policy ?? {},
        bindings: input.bindings ?? {},
      }),
    );
  }

  async activateRevision(tenantId: string, deploymentId: string, revisionId: string) {
    const deployment = await this.requireDeployment(tenantId, deploymentId);
    const revision = await this.revisions.findOneBy({ id: revisionId, deploymentId, tenantId });
    if (!revision) throw new NotFoundException('Deployment revision not found');
    await this.assertRevisionReady(tenantId, deploymentId, revision);
    const previousRevisionId = deployment.activeRevisionId;
    await this.dataSource.transaction(async (manager) => {
      await manager.query(`SELECT id FROM cloud_deployment WHERE id = $1 AND "tenantId" = $2 FOR UPDATE`, [deploymentId, tenantId]);
      await manager.query(`UPDATE cloud_deployment SET "activeRevisionId" = $1, status = 'active', "updatedAt" = now() WHERE id = $2 AND "tenantId" = $3`, [
        revision.id,
        deploymentId,
        tenantId,
      ]);
      await manager.query(
        `INSERT INTO cloud_audit_event (id, "tenantId", "correlationId", action, "actorId", details, "createdAt")
         VALUES (gen_random_uuid(), $1, gen_random_uuid(), $2, 'control-plane', $3, now())`,
        [
          tenantId,
          previousRevisionId ? 'deployment.rollback_or_promote' : 'deployment.activated',
          JSON.stringify({ deploymentId, previousRevisionId, revisionId }),
        ],
      );
    });
    return this.requireDeployment(tenantId, deploymentId);
  }

  listRuns(tenantId: string) {
    return this.runs.find({ where: { tenantId }, order: { createdAt: 'DESC' }, take: 100 });
  }

  async authorizeRun(tenantId: string, userId: string, runId: string, write: boolean) {
    const run = await this.getRun(tenantId, runId);
    const task = await this.cloudTasksRepo.findOneBy({ tenantId, cloudRunId: runId });
    const projectId = task?.projectId ?? (typeof run.trigger.projectId === 'string' ? run.trigger.projectId : undefined);
    if (!projectId) throw new BadRequestException('Cloud run project binding is unavailable');
    await this.projectAuth.assertRunProjectAccess(userId, projectId, write ? 'editor' : 'viewer', tenantId);
  }

  async getRun(tenantId: string, runId: string) {
    const run = await this.runs.findOneBy({ id: runId, tenantId });
    if (!run) throw new NotFoundException('Cloud run not found');
    return run;
  }

  async getRunDetails(tenantId: string, runId: string) {
    const run = await this.getRun(tenantId, runId);
    const [events, artifacts, attempts] = await Promise.all([
      this.listEvents(tenantId, runId),
      this.listArtifacts(tenantId, runId),
      this.attempts.find({ where: { runId }, order: { number: 'ASC' } }),
    ]);
    const usage = attempts.reduce<Record<string, number>>((total, attempt) => {
      for (const [key, value] of Object.entries(attempt.usage ?? {})) if (typeof value === 'number') total[key] = (total[key] ?? 0) + value;
      return total;
    }, {});
    return { run, events, artifacts, attempts, usage, estimatedCostCents: usage.costCents ?? usage.cost_cents ?? 0 };
  }

  async createAgencyRun(tenantId: string, userId: string, agencyId: string, input: { projectId: string; idempotencyKey: string; payload: unknown }) {
    await this.projectAuth.assertRunProjectAccess(userId, input.projectId, 'editor', tenantId);
    const deploymentId = await this.revisionTargets.resolveActiveDeploymentForAgency(tenantId, agencyId);
    const run = await this.createRun(tenantId, userId, {
      deploymentId,
      idempotencyKey: input.idempotencyKey,
      payload: input.payload,
      projectId: input.projectId,
      trigger: { type: 'desktop', agencyId, payload: input.payload },
    });
    const cloudTask = await this.cloudTasksRepo.findOneBy({ cloudRunId: run.id, tenantId });
    if (!cloudTask) throw new BadRequestException('Cloud task mirror was not created for agency run');
    return { run, cloudTask: this.cloudTasks.toTaskPayload(cloudTask) };
  }

  async getAppRun(tenantId: string, userId: string, appId: string, runId: string) {
    const [row] = await this.dataSource.query(
      `SELECT a."projectId", ar."revisionId", r.id, r.status, r.outcome
         FROM cloud_app_run ar JOIN cloud_app a ON a.id=ar."appId" AND a."tenantId"=ar."tenantId"
         JOIN cloud_run r ON r.id=ar."runId" AND r."tenantId"=ar."tenantId"
        WHERE ar."tenantId"=$1 AND ar."appId"=$2 AND ar."runId"=$3`,
      [tenantId, appId, runId],
    );
    if (!row) throw new NotFoundException('Cloud app run not found');
    await this.projectAuth.assertRunProjectAccess(userId, row.projectId, 'viewer', tenantId);
    return { runId: row.id, revisionId: row.revisionId, status: row.status, outcome: row.outcome };
  }

  async createAppRun(
    tenantId: string,
    userId: string,
    input: { appId: string; revisionId: string; agencyName: string; idempotencyKey: string; payload: unknown },
  ): Promise<{ runId: string }> {
    const [app] = await this.dataSource.query(
      `SELECT a."projectId",a."activeRevisionId",r.manifest FROM cloud_app a
        JOIN cloud_app_revision r ON r."tenantId"=a."tenantId" AND r."appId"=a.id
        WHERE a."tenantId"=$1 AND a.id=$2 AND r.id=$3`,
      [tenantId, input.appId, input.revisionId],
    );
    if (!app) throw new NotFoundException('Cloud app revision not found');
    await this.projectAuth.assertRunProjectAccess(userId, app.projectId, 'editor', tenantId);
    const requestedAgency = (app.manifest.agencies as Array<{ name: string; deploymentRevisionId: string }>).find((agency) => agency.name === input.agencyName);
    if (!requestedAgency) throw new NotFoundException('Agency is not part of this app revision');
    const payloadHash = 'inline:sha256:' + createHash('sha256').update(canonicalize(input.payload)).digest('hex');
    const idempotencyKey =
      'app:' +
      createHash('sha256')
        .update(JSON.stringify([tenantId, input.appId, userId, input.idempotencyKey]))
        .digest('hex');
    const existing = await this.runs.findOneBy({ tenantId, idempotencyKey });
    if (existing) {
      if (existing.trigger.appRevisionId !== input.revisionId || existing.trigger.agencyName !== input.agencyName || existing.inputRef !== payloadHash)
        throw new ConflictException('Idempotency key was used for a different app execution');
      return { runId: existing.id };
    }
    if (app.activeRevisionId !== input.revisionId) throw new ConflictException('Cloud app revision is not active');
    const revision = await this.revisions.findOneBy({ id: requestedAgency.deploymentRevisionId, tenantId, targetKind: 'agency' });
    if (!revision) throw new NotFoundException('Pinned agency revision is unavailable');
    await this.assertRevisionReady(tenantId, revision.deploymentId, revision);
    await this.killSwitches.assertExecutionAllowed({ tenantId, deploymentId: revision.deploymentId, artifactDigest: revision.artifactDigest });
    const agencyId = await this.revisionTargets.resolveAgencyId(tenantId, revision.id);
    await this.quota.reserveCloudRun(tenantId, idempotencyKey);
    const accepted = await this.dataSource.transaction(async (manager) => {
      const [current] = await manager.query('SELECT "activeRevisionId" FROM cloud_app WHERE "tenantId"=$1 AND id=$2 FOR UPDATE', [tenantId, input.appId]);
      const replay = await manager.findOneBy(CloudRunEntity, { tenantId, idempotencyKey });
      if (replay) {
        if (replay.trigger.appRevisionId !== input.revisionId || replay.trigger.agencyName !== input.agencyName || replay.inputRef !== payloadHash)
          throw new ConflictException('Idempotency key was used for a different app execution');
        return { runId: replay.id, created: false };
      }
      if (current?.activeRevisionId !== input.revisionId) throw new ConflictException('Cloud app revision is not active');
      const runId = randomUUID();
      const modules = (app.manifest.modules as Array<{ name: string; versionId: string; digest: string; configuration: Record<string, unknown> }>).map(
        ({ name, versionId, digest, configuration }) => ({ name, versionId, digest, configuration }),
      );
      const payload = modules.length ? { input: input.payload, modules } : input.payload;
      const trigger = { type: 'app', appId: input.appId, appRevisionId: input.revisionId, agencyName: input.agencyName, projectId: app.projectId, payload };
      await manager.save(
        manager.create(CloudRunEntity, {
          id: runId,
          tenantId,
          deploymentId: revision.deploymentId,
          deploymentRevisionId: revision.id,
          artifactDigest: revision.artifactDigest,
          idempotencyKey,
          trigger,
          inputRef: payloadHash,
          status: 'queued',
        }),
      );
      await manager.save(
        manager.create(CloudTaskEntity, {
          tenantId,
          projectId: app.projectId,
          agencyId,
          cloudRunId: runId,
          trigger,
          status: 'pending',
          executionVenue: 'cloud',
        }),
      );
      await manager.query(`INSERT INTO cloud_app_run ("runId","tenantId","appId","revisionId","agencyName","createdBy") VALUES ($1,$2,$3,$4,$5,$6)`, [
        runId,
        tenantId,
        input.appId,
        input.revisionId,
        input.agencyName,
        userId,
      ]);
      await manager.insert(CloudRunOutboxEntity, {
        schemaVersion: CLOUD_JOB_SCHEMA_VERSION,
        tenantId,
        runId,
        priority: 0,
        availableAt: new Date(),
        attempts: 0,
      });
      await manager.query(
        `INSERT INTO cloud_audit_event ("tenantId","correlationId","actorId",action,details)
         VALUES ($1,$2,$3,'cloud_app.run_queued',$4)`,
        [tenantId, randomUUID(), userId, { appId: input.appId, revisionId: input.revisionId, runId }],
      );
      return { runId, created: true };
    });
    if (accepted.created) {
      void this.runQueue.enqueue({ runId: accepted.runId, tenantId, deploymentRevisionId: revision.id, priority: 0 }).catch(() => {
        this.logger.warn(`Queue notification failed for app run ${accepted.runId}; outbox remains available`);
      });
    }
    return { runId: accepted.runId };
  }

  async createRun(
    tenantId: string,
    userId: string,
    input: { deploymentId: string; idempotencyKey: string; payload: unknown; projectId?: string; trigger?: Record<string, unknown> },
  ) {
    if (!input.idempotencyKey.trim() || input.idempotencyKey.length > 200) throw new BadRequestException('A valid Idempotency-Key header is required');
    if (input.projectId) await this.projectAuth.assertRunProjectAccess(userId, input.projectId, 'editor', tenantId);
    const existing = await this.runs.findOneBy({ tenantId, idempotencyKey: input.idempotencyKey });
    if (existing) {
      await this.ensureCloudTaskForRun(tenantId, existing, input.projectId);
      return existing;
    }
    const deployment = await this.requireDeployment(tenantId, input.deploymentId);
    if (deployment.status !== 'active' || !deployment.activeRevisionId) throw new BadRequestException('Deployment is not active');
    const revision = await this.revisions.findOneBy({ id: deployment.activeRevisionId, tenantId });
    if (!revision) throw new BadRequestException('Active deployment revision not found');
    await this.assertRevisionReady(tenantId, deployment.id, revision);
    await this.killSwitches.assertExecutionAllowed({ tenantId, deploymentId: deployment.id, artifactDigest: revision.artifactDigest });
    await this.quota.reserveCloudRun(tenantId, input.idempotencyKey);
    try {
      const runId = randomUUID();
      await this.dataSource.transaction(async (manager) => {
        const duplicate = await manager.findOneBy(CloudRunEntity, { tenantId, idempotencyKey: input.idempotencyKey });
        if (duplicate) return;
        const digest = createHash('sha256').update(JSON.stringify(input.payload)).digest('hex');
        await manager.save(
          manager.create(CloudRunEntity, {
            id: runId,
            tenantId,
            deploymentId: deployment.id,
            deploymentRevisionId: revision.id,
            artifactDigest: revision.artifactDigest,
            idempotencyKey: input.idempotencyKey,
            trigger: { ...(input.trigger ?? { type: 'api', payload: input.payload }), ...(input.projectId ? { projectId: input.projectId } : {}) },
            inputRef: `inline:sha256:${digest}`,
            status: 'queued',
          }),
        );
        await manager.save(
          manager.create(CloudRunOutboxEntity, {
            schemaVersion: CLOUD_JOB_SCHEMA_VERSION,
            tenantId,
            runId,
            priority: 0,
            availableAt: new Date(),
            attempts: 0,
          }),
        );
      });
      const persisted = await this.runs.findOneByOrFail({ tenantId, idempotencyKey: input.idempotencyKey });
      await this.ensureCloudTaskForRun(tenantId, persisted, input.projectId);
      await this.runQueue.enqueue({
        runId: persisted.id,
        tenantId,
        deploymentRevisionId: revision.id,
        priority: 0,
      });
      return persisted;
    } catch (error) {
      await this.quota.releaseCloudRun(input.idempotencyKey);
      throw error;
    }
  }

  async cancelRun(tenantId: string, runId: string) {
    const saved = await this.dataSource.transaction(async (manager) => {
      const run = await manager.findOne(CloudRunEntity, { where: { id: runId, tenantId }, lock: { mode: 'pessimistic_write' } });
      if (!run) throw new NotFoundException('Cloud run not found');
      if (['succeeded', 'failed', 'cancelled', 'timed_out'].includes(run.status)) return run;
      run.cancelRequestedAt = new Date();
      const pendingWithoutAttempt = run.status === 'cancel_requested' && !(await manager.existsBy(CloudRunAttemptEntity, { runId }));
      if (run.status === 'queued' || pendingWithoutAttempt) {
        run.status = 'cancelled';
        run.terminalAt = new Date();
        run.outcome = { code: 'CANCELLED_BEFORE_EXECUTION' };
        // Do not lock outbox after run: claim holds outbox first. Its status guard makes stale wakeups harmless.
        await manager.query(
          `UPDATE billing_quota_reservation SET status='released', "releasedAt"=now() WHERE "tenantId"=$1 AND "idempotencyKey"=$2 AND resource='cloud_run' AND status='active'`,
          [tenantId, run.idempotencyKey],
        );
        await manager.update(
          CloudTaskEntity,
          { cloudRunId: runId, tenantId },
          { status: 'cancelled', terminalAt: run.terminalAt, output: JSON.stringify(run.outcome) },
        );
        await manager.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [runId]);
        await manager.query(
          `INSERT INTO cloud_run_event (id, "runId", sequence, type, payload, "occurredAt") SELECT $1,$2,COALESCE(MAX(sequence),0)+1,'cancelled',$3,now() FROM cloud_run_event WHERE "runId"=$2`,
          [randomUUID(), runId, JSON.stringify(run.outcome)],
        );
      } else {
        run.status = 'cancel_requested';
      }
      return manager.save(run);
    });
    await this.cloudTasks.syncFromRunStatus(runId, saved.status as CloudRunState, saved.outcome);
    return saved;
  }

  async cancelTaskById(tenantId: string, userId: string, taskId: string) {
    const task = await this.requireCloudTask(tenantId, taskId);
    await this.projectAuth.assertRunProjectAccess(userId, task.projectId, 'editor', tenantId);
    const run = await this.cancelRun(tenantId, task.cloudRunId);
    const synced = await this.cloudTasksRepo.findOneBy({ id: task.id, tenantId });
    return { task: this.cloudTasks.toTaskPayload(synced ?? task), run };
  }

  async retryTaskById(tenantId: string, userId: string, taskId: string) {
    const task = await this.requireCloudTask(tenantId, taskId);
    await this.projectAuth.assertRunProjectAccess(userId, task.projectId, 'editor', tenantId);
    const run = await this.getRun(tenantId, task.cloudRunId);
    if (!['failed', 'timed_out', 'cancelled'].includes(run.status)) {
      throw new BadRequestException('Only terminal unsuccessful runs can be retried');
    }

    await this.dataSource.transaction(async (manager) => {
      await manager.update(CloudRunEntity, { id: run.id, tenantId }, { status: 'queued', outcome: null, terminalAt: null, cancelRequestedAt: null });
      const existingOutbox = await manager.findOneBy(CloudRunOutboxEntity, { runId: run.id });
      if (existingOutbox) {
        existingOutbox.availableAt = new Date();
        existingOutbox.deadLetteredAt = null;
        await manager.save(existingOutbox);
      } else {
        await manager.save(
          manager.create(CloudRunOutboxEntity, {
            schemaVersion: CLOUD_JOB_SCHEMA_VERSION,
            tenantId,
            runId: run.id,
            priority: 0,
            availableAt: new Date(),
            attempts: 0,
          }),
        );
      }
    });

    await this.runQueue.enqueue({
      runId: run.id,
      tenantId,
      deploymentRevisionId: run.deploymentRevisionId,
      priority: 0,
    });
    const savedTask = await this.cloudTasks.resetTaskForRetry(task.id, tenantId);
    const savedRun = await this.runs.findOneByOrFail({ id: run.id, tenantId });
    return { task: this.cloudTasks.toTaskPayload(savedTask), run: savedRun };
  }

  async retryRun(tenantId: string, userId: string, runId: string, _idempotencyKey: string, _projectId?: string) {
    const cloudTask = await this.cloudTasksRepo.findOneBy({ cloudRunId: runId, tenantId });
    if (!cloudTask) throw new BadRequestException('Run retry requires an associated cloud task; use POST /v1/cloud/tasks/:taskId/retry');
    const result = await this.retryTaskById(tenantId, userId, cloudTask.id);
    return result.run;
  }

  async listEvents(tenantId: string, runId: string, afterSequence = 0, limit = 100) {
    await this.getRun(tenantId, runId);
    if (!Number.isInteger(afterSequence) || afterSequence < 0) throw new BadRequestException('Event cursor must be a non-negative integer');
    if (!Number.isInteger(limit) || limit < 1 || limit > 1_000) throw new BadRequestException('Event limit must be between 1 and 1000');
    return this.events
      .createQueryBuilder('event')
      .where('event.runId = :runId', { runId })
      .andWhere('event.sequence > :afterSequence', { afterSequence })
      .orderBy('event.sequence', 'ASC')
      .take(limit)
      .getMany();
  }

  async listArtifacts(tenantId: string, runId: string) {
    await this.getRun(tenantId, runId);
    return this.runArtifacts.find({ where: { tenantId, runId }, order: { name: 'ASC' } });
  }

  private async ensureCloudTaskForRun(tenantId: string, run: CloudRunEntity, projectId?: string): Promise<void> {
    const revision = await this.revisions.findOneBy({ id: run.deploymentRevisionId, tenantId });
    if (!revision || revision.targetKind !== 'agency') return;
    if (!projectId?.trim()) throw new BadRequestException('projectId is required for agency deployment runs');
    this.projectAuth.assertValidProjectId(projectId);
    const agencyId = await this.revisionTargets.resolveAgencyId(tenantId, revision.id);
    await this.cloudTasks.createForRun({
      tenantId,
      projectId,
      agencyId,
      cloudRunId: run.id,
      trigger: run.trigger,
      status: 'pending',
    });
  }

  private async requireCloudTask(tenantId: string, taskId: string) {
    const task = await this.cloudTasksRepo.findOneBy({ id: taskId, tenantId });
    if (!task) throw new NotFoundException('Cloud task not found');
    return task;
  }

  private async requireDeployment(tenantId: string, id: string) {
    const deployment = await this.deployments.findOneBy({ id, tenantId });
    if (!deployment) throw new NotFoundException('Cloud deployment not found');
    return deployment;
  }

  private async assertRevisionReady(tenantId: string, deploymentId: string, revision: CloudDeploymentRevisionEntity): Promise<void> {
    const artifact = await this.artifacts.findOneBy({ digest: revision.artifactDigest, status: 'approved' });
    if (!artifact || artifact.suspendedAt) throw new BadRequestException('Artifact is unavailable');
    const manifest = artifact.manifest as { ref?: unknown; version?: unknown };
    await this.marketplace.requireArtifactAccess(tenantId, {
      ref: typeof manifest.ref === 'string' ? manifest.ref : `digest:${artifact.digest}`,
      version: typeof manifest.version === 'string' ? manifest.version : null,
      digest: artifact.digest,
    });
    const killSwitch = await this.dataSource.query(
      `SELECT id FROM cloud_kill_switch WHERE "liftedAt" IS NULL AND ("expiresAt" IS NULL OR "expiresAt" > CURRENT_TIMESTAMP)
       AND (("scopeType" = 'tenant' AND "scopeId" = $1) OR ("scopeType" = 'deployment' AND "scopeId" = $2)
         OR ("scopeType" = 'artifact' AND "scopeId" = $3)) LIMIT 1`,
      [tenantId, deploymentId, revision.artifactDigest],
    );
    if (Array.isArray(killSwitch) && (Array.isArray(killSwitch[0]) ? killSwitch[0].length : killSwitch.length))
      throw new BadRequestException('Deployment is blocked by an active kill switch');
    const required = ((artifact.manifest as { secrets?: unknown }).secrets ?? []) as unknown;
    if (!Array.isArray(required) || required.some((name) => typeof name !== 'string')) throw new BadRequestException('Artifact secret manifest is invalid');
    for (const logicalName of required) {
      const secretId = revision.bindings[logicalName];
      if (!secretId) throw new BadRequestException(`Missing required secret binding: ${logicalName}`);
      const rows = await this.dataSource.query(`SELECT id FROM cloud_secret_metadata WHERE id = $1 AND "tenantId" = $2 AND status = 'active' LIMIT 1`, [
        secretId,
        tenantId,
      ]);
      if (!Array.isArray(rows) || !(Array.isArray(rows[0]) ? rows[0].length : rows.length))
        throw new BadRequestException(`Secret binding is unavailable: ${logicalName}`);
    }
  }
}
