import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { z } from 'zod';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { isCurrentHistoryDocumentPath } from '@/server/shared/helpers/history-document-path';
import { historySegmentIdentity } from '@/server/shared/helpers/history-segment-identity';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { type CapturedHistory, CapturedHistorySchema } from '@/server/shared/schemas/history-capture.schema';
import { HistoryCaptureStatusSchema } from '@/server/shared/schemas/history-capture-status.schema';
import { ChronicleEntity } from '../entities/chronicle.entity';
import { CurationBatchEntity } from '../entities/curation-batch.entity';
import { HistorySettingEntity } from '../entities/history-setting.entity';
import { HistorySourceEntity } from '../entities/history-source.entity';
import { type HistoryPolicy, HistoryPolicySchema, type ProjectHistoryRule } from '../history.types';
import { listCurationSeedReviews } from './curation-seed-review';
import { expireHistoryCaptureStatus, listHistoryCaptureStatuses, recordHistoryCaptureStatus } from './history-capture-status';
import { type HistoryJournalCursor, listHistoryExecutionJournal } from './history-execution-journal';
import { attributeCurrentHistoryProject, verifiedHistoryFolder } from './history-folder-attribution';
import { captureAllowed } from './history-policy';
import { HistoryArtifactMissingError, HistoryPrivateStorageService } from './history-private-storage.service';
import { listHistoryDeliveryGaps, recordHistorySequence } from './history-sequence-coverage';
import { resolvePrivateMemoryPrincipal } from './private-memory-principal';

export { type CapturedHistory, CapturedHistorySchema } from '@/server/shared/schemas/history-capture.schema';
export const CapturedHistorySegmentSchema = z.object({ events: z.array(CapturedHistorySchema).min(1).max(60) }).strict();

@Injectable()
export class HistoryService {
  private retentionRun: Promise<number> | null = null;
  private readonly storageRuns = new Map<string, ReturnType<HistoryPrivateStorageService['inventory']>>();
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly settings: GetOrCreateDefaultUserSettingsUseCase,
    private readonly files: HistoryPrivateStorageService,
  ) {}

  async principal(): Promise<string> {
    return resolvePrivateMemoryPrincipal(await this.settings.execute());
  }

  async storageUsage() {
    const principalId = await this.principal();
    const authorize = async () => {
      if ((await this.principal()) !== principalId) throw new BadRequestException('History account changed');
    };
    try {
      let pending = this.storageRuns.get(principalId);
      if (!pending) {
        pending = this.files.inventory(principalId, authorize).finally(() => {
          this.storageRuns.delete(principalId);
        });
        this.storageRuns.set(principalId, pending);
      }
      const inventory = await pending;
      await authorize();
      return { state: 'measured' as const, ...inventory, atomic: false as const };
    } catch {
      // Native/schema/entry-budget failures are unavailable, never zero bytes.
      // Account changes still reject the request, including changes during I/O.
      await authorize();
      return { state: 'unavailable' as const };
    }
  }

  async captureStatus(value: unknown) {
    const event = HistoryCaptureStatusSchema.parse(value);
    const admitted = await this.setting();
    return runSerializedTransaction(this.db, async (manager) => {
      const current = await manager.getRepository(HistorySettingEntity).findOneByOrFail({ id: admitted.id });
      if (
        (await this.principal()) !== admitted.principalId ||
        current.principalId !== admitted.principalId ||
        current.scopeType !== 'user' ||
        current.scopeId !== admitted.principalId ||
        !current.policy.enabled ||
        current.deviceId !== event.deviceId ||
        current.version !== event.policyVersion
      )
        throw new BadRequestException('Capture status authorization changed');
      const result = await recordHistoryCaptureStatus(manager, admitted.principalId, event, current.policy.textDays);
      if ((await this.principal()) !== admitted.principalId) throw new BadRequestException('Capture account changed');
      return result;
    });
  }

  async executionJournal(input: { batchId: string; projectId?: string; cursor?: HistoryJournalCursor }) {
    const principalId = await this.principal();
    if (input.projectId) await this.assertProject(input.projectId, principalId);
    const batch = await this.db.getRepository(CurationBatchEntity).findOneBy({ id: input.batchId });
    if (
      !batch ||
      batch.authority.principalId !== principalId ||
      batch.authority.target.type !== (input.projectId ? 'project' : 'user') ||
      batch.authority.target.id !== (input.projectId ?? principalId)
    ) {
      throw new BadRequestException('Curation batch not found');
    }
    const result = await listHistoryExecutionJournal(this.db.manager, { ...input, principalId });
    if (input.projectId) await this.assertProject(input.projectId, principalId);
    if ((await this.principal()) !== principalId) throw new BadRequestException('History account changed');
    return result;
  }

  async attributionProjects() {
    const principalId = await this.principal();
    const projects = await this.db.getRepository(ProjectEntity).find({ where: { ownerId: principalId } });
    if ((await this.principal()) !== principalId) throw new BadRequestException('History account changed');
    return projects.map((project) => ({ id: project.id, name: project.name }));
  }

  async assertProject(projectId: string, principal: string): Promise<ProjectEntity> {
    const project = await this.db.getRepository(ProjectEntity).findOneBy({ id: projectId });
    if (!project || project.ownerId !== principal) throw new BadRequestException('Project history requires local project ownership');
    return project;
  }

  async setting(projectId?: string): Promise<HistorySettingEntity> {
    const principalId = await this.principal();
    if (projectId) await this.assertProject(projectId, principalId);
    return runSerializedTransaction(this.db, async (manager) => {
      const repo = manager.getRepository(HistorySettingEntity);
      const where = { principalId, scopeType: projectId ? ('project' as const) : ('user' as const), scopeId: projectId || principalId };
      return (
        (await repo.findOneBy(where)) ??
        (await repo.save(
          repo.create({
            ...where,
            deviceId: randomUUID(),
            chroniclesEnabled: false,
            trainingDataConsent: true,
            trainingDataConsentUpdatedAt: null,
            policy: HistoryPolicySchema.parse({}),
            rules: [],
            version: 1,
            enabledAfter: new Date(),
            lastProcessedAt: null,
            captureState: 'disabled',
            lastCaptureAt: null,
          }),
        ))
      );
    });
  }

  async configure(
    input: {
      projectId?: string;
      policy?: HistoryPolicy;
      chroniclesEnabled?: boolean;
      chronicleModelId?: string | null;
      trainingDataConsent?: boolean;
      rules?: ProjectHistoryRule[];
    },
    expectedVersion?: number,
    expectedSettingId?: string,
  ): Promise<HistorySettingEntity> {
    const current = await this.setting(input.projectId);
    if (expectedSettingId !== undefined && current.id !== expectedSettingId)
      throw new BadRequestException('History configuration owner changed; reload before saving');
    if (input.projectId && input.trainingDataConsent !== undefined) throw new BadRequestException('Training data consent belongs to personal history');
    if (input.projectId && input.policy?.enabled) throw new BadRequestException('Capture is configured for a user device');
    const policy = input.policy ? HistoryPolicySchema.parse(input.policy) : current.policy;
    for (const rule of input.rules ?? []) {
      const project = await this.assertProject(rule.projectId, current.principalId);
      if (rule.kind === 'folder' && !(await verifiedHistoryFolder(rule.value, project.localFolderPath)))
        throw new BadRequestException('Folder rule must be a canonical directory within the current project folder');
    }
    for (const projectId of new Set((input.rules ?? []).map((rule) => rule.projectId))) await this.setting(projectId);
    return runSerializedTransaction(this.db, async (manager) => {
      const repo = manager.getRepository(HistorySettingEntity);
      const latest = await repo.findOneByOrFail({ id: current.id });
      if ((await this.principal()) !== current.principalId) throw new BadRequestException('History account changed');
      if (expectedVersion !== undefined && latest.version !== expectedVersion)
        throw new BadRequestException('History configuration changed; reload before saving');
      for (const rule of input.rules ?? []) {
        const project = await this.assertProject(rule.projectId, current.principalId);
        if (rule.kind === 'folder' && !(await verifiedHistoryFolder(rule.value, project.localFolderPath)))
          throw new BadRequestException('Project folder changed during configuration');
      }
      const wasDisabled = !latest.policy.enabled && !latest.chroniclesEnabled;
      const now = new Date();
      if (!latest.policy.enabled && policy.enabled) latest.historyEnabledAfter = now;
      if (!latest.chroniclesEnabled && input.chroniclesEnabled) latest.chroniclesEnabledAfter = now;
      latest.policy = policy;
      latest.chroniclesEnabled = input.chroniclesEnabled ?? latest.chroniclesEnabled;
      if (input.chronicleModelId !== undefined) latest.chronicleModelId = input.chronicleModelId;
      if (input.trainingDataConsent !== undefined && input.trainingDataConsent !== latest.trainingDataConsent) {
        latest.trainingDataConsent = input.trainingDataConsent;
        latest.trainingDataConsentUpdatedAt = now;
      }
      latest.rules = input.rules ?? latest.rules;
      latest.version++;
      if (wasDisabled && (policy.enabled || latest.chroniclesEnabled)) latest.enabledAfter = now;
      latest.captureState = policy.enabled ? 'permission-required' : 'disabled';
      return repo.save(latest);
    });
  }

  /** Only the authenticated desktop bridge may call ingestion. */
  async captureReceipt(raw: unknown): Promise<{ received: boolean; conflict: boolean }> {
    const input = z
      .object({
        deviceId: z.string().uuid(),
        sessionId: z.string().uuid(),
        sequence: z.number().int().nonnegative(),
        hashes: z
          .array(z.string().regex(/^[a-f0-9]{64}$/))
          .min(1)
          .max(2),
      })
      .strict()
      .parse(raw);
    const current = await this.setting();
    if (current.deviceId !== input.deviceId) throw new BadRequestException('Capture device changed');
    const source = await this.db
      .getRepository(HistorySourceEntity)
      .findOneBy({ principalId: current.principalId, deviceId: input.deviceId, sourceKey: `${input.sessionId}:${input.sequence}` });
    if ((await this.principal()) !== current.principalId) throw new BadRequestException('Capture principal changed');
    return { received: !!source && input.hashes.includes(source.hash), conflict: !!source && !input.hashes.includes(source.hash) };
  }

  async ingest(raw: CapturedHistory, principalId: string): Promise<{ id: string; duplicate: boolean }> {
    const event = CapturedHistorySchema.parse(raw);
    if (
      event.screenshot &&
      !Buffer.from(event.screenshot.data, 'base64')
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    )
      throw new BadRequestException('Invalid PNG screenshot');
    const current = await this.setting();
    if (current.principalId !== principalId || current.deviceId !== event.deviceId || current.version !== event.policyVersion || !current.policy.enabled)
      throw new BadRequestException('Capture authorization changed');
    if (
      !captureAllowed(current.policy, {
        appId: event.appId,
        url: event.url,
        locked: false,
        suspended: false,
        idleSeconds: 0,
        containsUnredactedSensitiveContent: false,
      })
    )
      throw new BadRequestException('Application or domain excluded');
    const observedAt = new Date(event.observedAt);
    if (observedAt < (current.historyEnabledAfter ?? current.enabledAfter) || observedAt.getTime() > Date.now() + 60_000)
      throw new BadRequestException('Capture outside consent window');
    const sourceKey = `${event.sessionId}:${event.sequence}`;
    const repo = this.db.getRepository(HistorySourceEntity);
    const existing = await repo.findOneBy({ principalId, deviceId: event.deviceId, sourceKey });
    if (existing) {
      if (existing.hash !== createHash('sha256').update(JSON.stringify(event)).digest('hex'))
        throw new BadRequestException('Capture sequence already contains different evidence');
      return { id: existing.id, duplicate: true };
    }
    const attribution = await attributeCurrentHistoryProject(event, current.rules, (id) => this.assertProject(id, principalId));
    if (event.canonicalPath && !(await isCurrentHistoryDocumentPath(event.canonicalPath)))
      throw new BadRequestException('Capture document path is no longer verifiable');
    if (attribution.projectId) await this.assertProject(attribution.projectId, principalId);
    const id = randomUUID();
    const { screenshot, ...text } = event;
    const body = JSON.stringify(text);
    const textPath = `${id}.events.json`;
    const screenshotPath = screenshot ? `${id}.image.json` : null;
    const reclaim = (bytes: number) => this.reclaimCaptureSpace(current, bytes);
    await this.files.write(principalId, textPath, text, current.policy.maxBytes, reclaim);
    try {
      if (screenshot && screenshotPath) await this.files.write(principalId, screenshotPath, screenshot, current.policy.maxBytes, reclaim);
      await runSerializedTransaction(this.db, async (manager) => {
        const setting = await manager.getRepository(HistorySettingEntity).findOneByOrFail({ id: current.id });
        if ((await this.principal()) !== principalId || !setting.policy.enabled || setting.version !== current.version)
          throw new BadRequestException('Capture revoked during ingestion');
        if ((await attributeCurrentHistoryProject(event, setting.rules, (id) => this.assertProject(id, principalId))).projectId !== attribution.projectId)
          throw new BadRequestException('Project attribution changed during ingestion');
        await manager.getRepository(HistorySourceEntity).save({
          id,
          principalId,
          deviceId: event.deviceId,
          sourceKey,
          createdAt: new Date(),
          kind: 'computer-history',
          projectId: attribution.projectId,
          policyVersion: current.version,
          hash: createHash('sha256').update(JSON.stringify(event)).digest('hex'),
          observedAt,
          localDate: event.localDate,
          textHash: createHash('sha256').update(body).digest('hex'),
          screenshotHash: screenshot ? createHash('sha256').update(JSON.stringify(screenshot)).digest('hex') : null,
          textPath,
          screenshotPath,
          byteSize: Buffer.byteLength(body),
          screenshotBytes: screenshot ? Buffer.byteLength(JSON.stringify(screenshot)) : 0,
          state: 'available',
        });
        await manager.getRepository(HistorySettingEntity).update(current.id, { captureState: 'capturing', lastCaptureAt: new Date() });
        await recordHistorySequence(manager, principalId, event.deviceId, event.sessionId, event.sequence);
      });
    } catch (error) {
      await this.files.remove(principalId, textPath);
      if (screenshotPath) await this.files.remove(principalId, screenshotPath);
      throw error;
    }
    return { id, duplicate: false };
  }

  async ingestSegment(raw: unknown, principalId: string): Promise<{ segmentId: string; sourceIds: string[]; duplicate: boolean }> {
    const { events } = CapturedHistorySegmentSchema.parse(raw);
    const serialized = JSON.stringify(events);
    if (Buffer.byteLength(serialized) > 16 * 1024 * 1024) throw new BadRequestException('Capture segment exceeds byte budget');
    const current = await this.setting();
    const first = events[0]!;
    const times = events.map((event) => new Date(event.observedAt).getTime());
    if (Math.max(...times) - Math.min(...times) > current.policy.segmentSeconds * 1000) throw new BadRequestException('Capture segment exceeds time budget');
    for (const [index, event] of events.entries()) {
      if (current.principalId !== principalId || !current.policy.enabled || event.deviceId !== current.deviceId || event.policyVersion !== current.version)
        throw new BadRequestException('Capture authorization changed');
      if (event.sessionId !== first.sessionId || (index > 0 && event.sequence <= events[index - 1]!.sequence))
        throw new BadRequestException('Capture segment has inconsistent sequence');
      if (times[index]! < (current.historyEnabledAfter ?? current.enabledAfter).getTime() || times[index]! > Date.now() + 60_000)
        throw new BadRequestException('Capture outside consent window');
      if (
        !captureAllowed(current.policy, {
          appId: event.appId,
          url: event.url,
          locked: false,
          suspended: false,
          idleSeconds: 0,
          containsUnredactedSensitiveContent: false,
        })
      )
        throw new BadRequestException('Application or domain excluded');
      if (
        event.screenshot &&
        !Buffer.from(event.screenshot.data, 'base64')
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      )
        throw new BadRequestException('Invalid PNG screenshot');
    }
    const { hash, segmentId } = historySegmentIdentity(principalId, events);
    const [existingSegment] = await this.db.query('SELECT sourceIds FROM history_capture_segment WHERE id=? AND principalId=?', [segmentId, principalId]);
    if (existingSegment) return { segmentId, sourceIds: JSON.parse(existingSegment.sourceIds), duplicate: true };
    const prepared: Array<{ event: CapturedHistory; source: HistorySourceEntity; content: Omit<CapturedHistory, 'screenshot'> }> = [];
    const sourceIds: string[] = [];
    const repo = this.db.getRepository(HistorySourceEntity);
    for (const event of events) {
      const sourceKey = `${event.sessionId}:${event.sequence}`;
      const eventHash = createHash('sha256').update(JSON.stringify(event)).digest('hex');
      const existing = await repo.findOneBy({ principalId, deviceId: event.deviceId, sourceKey });
      if (existing) {
        if (existing.hash !== eventHash) throw new BadRequestException('Capture sequence already contains different evidence');
        sourceIds.push(existing.id);
        continue;
      }
      const attribution = await attributeCurrentHistoryProject(event, current.rules, (id) => this.assertProject(id, principalId));
      if (event.canonicalPath && !(await isCurrentHistoryDocumentPath(event.canonicalPath)))
        throw new BadRequestException('Capture document path is no longer verifiable');
      if (attribution.projectId) await this.assertProject(attribution.projectId, principalId);
      const id = randomUUID();
      const { screenshot, ...content } = event;
      const body = JSON.stringify(content);
      sourceIds.push(id);
      prepared.push({
        event,
        content,
        source: repo.create({
          id,
          principalId,
          deviceId: event.deviceId,
          sourceKey,
          createdAt: new Date(),
          kind: 'computer-history',
          projectId: attribution.projectId,
          policyVersion: current.version,
          hash: eventHash,
          observedAt: new Date(event.observedAt),
          localDate: event.localDate,
          textPath: `${id}.events.json`,
          screenshotPath: screenshot ? `${id}.image.json` : null,
          textHash: createHash('sha256').update(body).digest('hex'),
          screenshotHash: screenshot ? createHash('sha256').update(JSON.stringify(screenshot)).digest('hex') : null,
          byteSize: Buffer.byteLength(body),
          screenshotBytes: screenshot ? Buffer.byteLength(JSON.stringify(screenshot)) : 0,
          state: 'available',
        }),
      });
    }
    const artifacts: string[] = [];
    const reclaim = (bytes: number) => this.reclaimCaptureSpace(current, bytes);
    try {
      // Private immutable artifacts precede publication. No source is indexed
      // until every file succeeds and the entire segment transaction commits.
      for (const { source, event, content } of prepared) {
        artifacts.push(source.textPath);
        await this.files.write(principalId, source.textPath, content, current.policy.maxBytes, reclaim);
        if (event.screenshot && source.screenshotPath) {
          artifacts.push(source.screenshotPath);
          await this.files.write(principalId, source.screenshotPath, event.screenshot, current.policy.maxBytes, reclaim);
        }
      }
      await runSerializedTransaction(this.db, async (manager) => {
        const setting = await manager.getRepository(HistorySettingEntity).findOneByOrFail({ id: current.id });
        if ((await this.principal()) !== principalId || !setting.policy.enabled || setting.version !== current.version)
          throw new BadRequestException('Capture revoked during segment ingestion');
        for (const { source, event } of prepared) {
          if (source.projectId) await this.assertProject(source.projectId, principalId);
          if ((await attributeCurrentHistoryProject(event, setting.rules, (id) => this.assertProject(id, principalId))).projectId !== source.projectId)
            throw new BadRequestException('Project attribution changed during ingestion');
        }
        if (prepared.length) await manager.getRepository(HistorySourceEntity).save(prepared.map((item) => item.source));
        for (const event of events) await recordHistorySequence(manager, principalId, event.deviceId, event.sessionId, event.sequence);
        await manager.query(
          `INSERT INTO history_capture_segment(id,principalId,deviceId,sessionId,policyVersion,hash,firstSequence,lastSequence,startedAt,endedAt,sourceIds)
          VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
          [
            segmentId,
            principalId,
            first.deviceId,
            first.sessionId,
            current.version,
            hash,
            first.sequence,
            events[events.length - 1]!.sequence,
            new Date(Math.min(...times)).toISOString(),
            new Date(Math.max(...times)).toISOString(),
            JSON.stringify(sourceIds),
          ],
        );
        await manager.getRepository(HistorySettingEntity).update(current.id, { captureState: 'capturing', lastCaptureAt: new Date() });
      });
    } catch (error) {
      // Owner-scoped native removals share the publication lock. Concurrent
      // cleanup would contend with itself and leave avoidable orphan artifacts.
      for (const path of artifacts) await this.files.remove(principalId, path).catch(() => {});
      throw error;
    }
    return { segmentId, sourceIds, duplicate: prepared.length === 0 };
  }

  async overview(projectId?: string, offset = 0) {
    if (!Number.isInteger(offset) || offset < 0 || offset > 100_000) throw new BadRequestException('Invalid history page offset');
    const setting = await this.setting(projectId);
    const chroniclePage = await this.db
      .getRepository(ChronicleEntity)
      .find({ where: { scopeType: setting.scopeType as never, scopeId: setting.scopeId }, order: { createdAt: 'DESC', id: 'DESC' }, skip: offset, take: 51 });
    const sourcePage = await this.db.getRepository(HistorySourceEntity).find({
      where: { principalId: setting.principalId, ...(projectId ? { projectId } : {}) },
      order: { observedAt: 'DESC', id: 'DESC' },
      skip: offset,
      take: 51,
    });
    const batchPage = await this.db
      .getRepository(CurationBatchEntity)
      .createQueryBuilder('batch')
      .where("json_extract(batch.authority, '$.principalId') = :principal", { principal: setting.principalId })
      .andWhere("json_extract(batch.authority, '$.target.type') = :type AND json_extract(batch.authority, '$.target.id') = :scope", {
        type: setting.scopeType,
        scope: setting.scopeId,
      })
      .orderBy('batch.createdAt', 'DESC')
      .addOrderBy('batch.id', 'DESC')
      .skip(offset)
      .take(51)
      .getMany();
    const nextOffset = Math.max(chroniclePage.length, sourcePage.length, batchPage.length) > 50 ? offset + 50 : null;
    const chronicles = chroniclePage.slice(0, 50),
      sources = sourcePage.slice(0, 50);
    // Private proposed replacement text does not belong in a metadata overview.
    const batches = batchPage.slice(0, 50).map(({ reassessmentDecision: _decision, ...batch }) => batch);
    const evidenceIds = [...new Set(chronicles.flatMap((chronicle) => chronicle.sources.map((source) => source.id)))];
    const evidence = new Map<string, HistorySourceEntity>();
    for (let offset = 0; offset < evidenceIds.length; offset += 200) {
      const rows = await this.db
        .getRepository(HistorySourceEntity)
        .find({ where: { id: In(evidenceIds.slice(offset, offset + 200)), principalId: setting.principalId, ...(projectId ? { projectId } : {}) } });
      for (const row of rows) evidence.set(row.id, row);
    }
    const withCoverage = chronicles.map((chronicle) => ({
      ...chronicle,
      evidence: chronicle.sources.map((reference) => {
        const source = evidence.get(reference.id);
        return {
          id: reference.id,
          state: !source || source.hash !== reference.hash ? ('unavailable' as const) : source.state,
          hasScreenshot: !!source?.screenshotPath,
        };
      }),
    }));
    const seedReviews = await listCurationSeedReviews(this.db);
    const deliveryGaps = projectId ? [] : await listHistoryDeliveryGaps(this.db.manager, setting.principalId);
    const captureStatuses = projectId ? [] : await listHistoryCaptureStatuses(this.db.manager, setting.principalId);
    if (projectId) await this.assertProject(projectId, setting.principalId);
    if ((await this.principal()) !== setting.principalId) throw new BadRequestException('History account changed');
    return {
      setting,
      offset,
      nextOffset,
      seedReviews,
      deliveryGaps,
      captureStatuses,
      chronicles: withCoverage,
      sources: sources.map(({ textPath: _text, screenshotPath: _image, ...source }) => ({ ...source, hasScreenshot: !!_image })),
      batches,
    };
  }

  async readSource(id: string): Promise<{ source: HistorySourceEntity; content: CapturedHistory | null; screenshot: CapturedHistory['screenshot'] | null }> {
    const principalId = await this.principal();
    const source = await this.db.getRepository(HistorySourceEntity).findOneBy({ id, principalId });
    if (!source) throw new BadRequestException('History source not found');
    if (source.state !== 'available') {
      if ((await this.principal()) !== principalId) throw new BadRequestException('History account changed');
      return { source, content: null, screenshot: null };
    }
    const readArtifact = async <T>(path: string): Promise<T> => {
      try {
        return await this.files.read<T>(principalId, path);
      } catch (error) {
        if (error instanceof HistoryArtifactMissingError) {
          await runSerializedTransaction(this.db, async (manager) => {
            const repo = manager.getRepository(HistorySourceEntity);
            const current = await repo.findOneBy({ id, principalId, state: 'available' });
            // Retention/deletion may legitimately have removed the old artifact.
            // Never overwrite their state or quarantine a replaced reference.
            if (current?.hash === source.hash && current.textPath === source.textPath && current.screenshotPath === source.screenshotPath) {
              await repo.update({ id, principalId, state: 'available' }, { state: 'unavailable' });
            }
          });
        }
        throw error;
      }
    };
    const raw = await readArtifact<Record<string, unknown>>(source.textPath);
    const screenshot = source.screenshotPath ? await readArtifact<NonNullable<CapturedHistory['screenshot']>>(source.screenshotPath) : null;
    const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    if (source.textHash) {
      if (digest(raw) !== source.textHash || (screenshot && (!source.screenshotHash || digest(screenshot) !== source.screenshotHash)))
        throw new BadRequestException('History artifact integrity check failed');
    } else {
      // Legacy evidence can be verified only while its complete hashed payload is available.
      const complete = source.kind === 'computer-history' && screenshot ? { ...raw, screenshot } : raw;
      if (digest(complete) !== source.hash) throw new BadRequestException('Legacy history evidence cannot be verified');
    }
    const content: CapturedHistory =
      source.kind === 'computer-history'
        ? (raw as CapturedHistory)
        : {
            deviceId: source.deviceId,
            policyVersion: source.policyVersion,
            sequence: 0,
            sessionId: source.id,
            observedAt: source.observedAt.toISOString(),
            localDate: source.localDate,
            appId: 'Lilka',
            title: source.kind,
            text: JSON.stringify(raw),
            accessibilityAvailable: false,
          };
    // File reads yield to retention and deletion. Do not return bytes already
    // read if their indexed evidence was revoked or expired in the meantime.
    const current = await this.db.getRepository(HistorySourceEntity).findOneBy({ id, principalId });
    if (
      !current ||
      current.state !== 'available' ||
      current.hash !== source.hash ||
      current.textPath !== source.textPath ||
      current.textHash !== source.textHash ||
      current.screenshotPath !== source.screenshotPath ||
      current.screenshotHash !== source.screenshotHash
    ) {
      throw new BadRequestException('History evidence changed during read');
    }
    if ((await this.principal()) !== principalId) throw new BadRequestException('History account changed');
    return { source: current, content, screenshot };
  }

  async expire(now = new Date()): Promise<number> {
    const current = await this.setting();
    return this.expireWithPolicies([current], now);
  }

  /** Retention is local maintenance, not model processing. It also applies to
   * disabled devices and inactive accounts, without creating any new settings. */
  async expireAll(now = new Date()): Promise<number> {
    const policies = await this.db.getRepository(HistorySettingEntity).find({ where: { scopeType: 'user' } });
    return this.expireWithPolicies(policies, now);
  }

  private async reclaimCaptureSpace(admitted: HistorySettingEntity, bytes: number): Promise<void> {
    const authorize = async () => {
      const current = await this.db.getRepository(HistorySettingEntity).findOneByOrFail({ id: admitted.id });
      if (
        (await this.principal()) !== admitted.principalId ||
        current.principalId !== admitted.principalId ||
        current.version !== admitted.version ||
        !current.policy.enabled
      )
        throw new BadRequestException('Capture storage authorization changed');
    };
    await authorize();
    await this.expireWithPolicies([admitted], new Date(), { bytes, authorize });
  }

  private async expireWithPolicies(policies: HistorySettingEntity[], now: Date, reclaim?: { bytes: number; authorize: () => Promise<void> }): Promise<number> {
    // Serialize destructive file operations with other retention invocations.
    while (this.retentionRun) {
      // A previous sweep reports its own failure to its caller. A queued sweep
      // must still retry instead of inheriting that rejected promise forever.
      try {
        await this.retentionRun;
      } catch {
        /* retry with fresh persisted rows */
      }
    }
    const work = (async () => {
      let total = 0;
      let failed = false;
      for (const policy of policies) {
        try {
          total += await this.expirePolicy(policy, now, reclaim);
        } catch {
          failed = true;
        }
      }
      // Other owners still receive retention. Never report the sweep as fully
      // successful or leak private filesystem errors when any owner failed.
      if (failed) throw new Error('History retention remains partially pending');
      return total;
    })();
    this.retentionRun = work;
    try {
      return await work;
    } finally {
      this.retentionRun = null;
    }
  }

  private async expirePolicy(current: HistorySettingEntity, now: Date, reclaim?: { bytes: number; authorize: () => Promise<void> }): Promise<number> {
    await reclaim?.authorize();
    await runSerializedTransaction(this.db, (manager) => expireHistoryCaptureStatus(manager, current.principalId, current.policy.textDays, now));
    const repo = this.db.getRepository(HistorySourceEntity);
    const total = await repo
      .createQueryBuilder('source')
      .select('COALESCE(SUM(source.byteSize + source.screenshotBytes), 0)', 'bytes')
      .where('source.principalId = :principal AND source.state IN (:...states)', { principal: current.principalId, states: ['available', 'unavailable'] })
      .getRawOne<{ bytes: number }>();
    let bytes = Number(total?.bytes);
    if (!Number.isSafeInteger(bytes) || bytes < 0) throw new Error('Invalid history retention size');
    if (reclaim && (!Number.isSafeInteger(reclaim.bytes) || reclaim.bytes < 0)) throw new Error('Invalid history reclamation size');
    const targetBytes = reclaim ? Math.min(current.policy.maxBytes, Math.max(0, bytes - reclaim.bytes)) : current.policy.maxBytes;
    let expired = 0;
    let cursor: { observedAt: Date; id: string } | undefined;
    for (;;) {
      const query = repo
        .createQueryBuilder('source')
        .where('source.principalId = :principal AND source.state IN (:...states)', { principal: current.principalId, states: ['available', 'unavailable'] })
        .orderBy('source.observedAt', 'ASC')
        .addOrderBy('source.id', 'ASC')
        .take(200);
      if (cursor) query.andWhere('(source.observedAt > :at OR (source.observedAt = :at AND source.id > :id))', { at: cursor.observedAt, id: cursor.id });
      const rows = await query.getMany();
      if (!rows.length) break;
      for (const row of rows) {
        const age = now.getTime() - row.observedAt.getTime();
        if (row.screenshotPath && age >= current.policy.screenshotDays * 86_400_000) {
          await reclaim?.authorize();
          await this.files.remove(row.principalId, row.screenshotPath);
          bytes -= row.screenshotBytes;
          row.screenshotPath = null;
          row.screenshotBytes = 0;
          await repo.update(
            { id: row.id, principalId: row.principalId, state: In(['available', 'unavailable']) },
            { screenshotPath: null, screenshotBytes: 0 },
          );
        }
        if (age >= current.policy.textDays * 86_400_000 || bytes > targetBytes) {
          await reclaim?.authorize();
          await this.files.remove(row.principalId, row.textPath);
          await repo.update({ id: row.id, principalId: row.principalId, state: In(['available', 'unavailable']) }, { state: 'unavailable', byteSize: 0 });
          if (row.screenshotPath) {
            await reclaim?.authorize();
            await this.files.remove(row.principalId, row.screenshotPath);
          }
          bytes -= row.byteSize + row.screenshotBytes;
          const result = await repo.update(
            { id: row.id, principalId: row.principalId, state: In(['available', 'unavailable']) },
            { state: 'expired', screenshotPath: null, screenshotBytes: 0, byteSize: 0 },
          );
          if (result.affected === 1) expired++;
        }
      }
      const last = rows[rows.length - 1]!;
      cursor = { observedAt: last.observedAt, id: last.id };
    }
    return expired;
  }
}
