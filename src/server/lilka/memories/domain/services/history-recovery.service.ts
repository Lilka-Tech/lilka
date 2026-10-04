import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { ChronicleEntity } from '../entities/chronicle.entity';
import { CurationBatchEntity } from '../entities/curation-batch.entity';
import { HistorySettingEntity } from '../entities/history-setting.entity';
import { HistorySourceEntity } from '../entities/history-source.entity';
import { MemoryCurationWriteEntity } from '../entities/memory-curation-write.entity';
import { CurationAuthoritySchema } from '../history.types';
import { HistoryService } from './history.service';
import { attributeCurrentHistoryProject } from './history-folder-attribution';
import { nativeMemoryRecordId } from './memory-record-identity';
import { memoryResultObject } from './memory-result';
import { mempalaceDrawerId } from './mempalace-drawer-id';
import { retireStaleUnwrittenCuration } from './retire-stale-curation';
import { ScopedMemoryMcpGateway } from './scoped-memory-mcp-gateway.service';

@Injectable()
export class HistoryRecoveryService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly history: HistoryService,
    private readonly gateway: ScopedMemoryMcpGateway,
  ) {}

  /** Explicit user action only. Never reset an envelope that an executor used. */
  async reauthorizeUnstarted(batchId: string): Promise<{ projectId?: string }> {
    const batch = await this.db.getRepository(CurationBatchEntity).findOneBy({ id: batchId });
    const principalId = await this.history.principal();
    if (!batch || batch.authority.principalId !== principalId) throw new Error('Curation batch not found');
    CurationAuthoritySchema.parse(batch.authority);
    if (batch.authority.reassessment) throw new Error('Record reassessment execution is not ready');
    if (batch.state !== 'failed' || batch.attempts !== 0 || batch.errorCode !== 'CURATION_POLICY_REAUTHORIZATION_REQUIRED')
      throw new Error('Only unstarted stale-policy batches can be reauthorized');
    const projectId = batch.authority.target.type === 'project' ? batch.authority.target.id : undefined;
    const setting = await this.history.setting(projectId);
    const personal = await this.history.setting();
    const hasHistory = batch.sources.some((source) => source.kind === 'computer-history');
    if ((batch.purpose === 'chronicle' && !setting.chroniclesEnabled) || (hasHistory && !personal.policy.enabled))
      throw new Error('Required source processing is disabled');
    if (hasHistory && batch.authority.deviceId !== personal.deviceId) throw new Error('Capture device changed');
    for (const reference of batch.sources) {
      const result = await this.history.readSource(reference.id);
      if (result.source.state !== 'available' || result.source.hash !== reference.hash) throw new Error('Curation evidence is no longer available');
      if (
        projectId &&
        (result.source.projectId !== projectId ||
          (reference.kind === 'computer-history' &&
            (!result.content ||
              (await attributeCurrentHistoryProject(result.content, personal.rules, (id) => this.history.assertProject(id, principalId))).projectId !==
                projectId)))
      )
        throw new Error('Project attribution revoked');
    }
    await runSerializedTransaction(this.db, async (manager) => {
      if ((await this.history.principal()) !== principalId) throw new Error('Curation principal changed');
      // Read existing settings directly; setting() itself uses the write coordinator.
      const currentSetting = await manager.getRepository(HistorySettingEntity).findOneBy({ id: setting.id });
      const currentPersonal = await manager.getRepository(HistorySettingEntity).findOneBy({ id: personal.id });
      if (currentSetting?.version !== setting.version || currentPersonal?.version !== personal.version)
        throw new Error('Policy changed during reauthorization');
      if (projectId) await this.history.assertProject(projectId, principalId);
      for (const reference of batch.sources) {
        const source = await manager.getRepository(HistorySourceEntity).findOneBy({ id: reference.id, principalId, state: 'available' });
        if (!source || source.hash !== reference.hash || (projectId && source.projectId !== projectId))
          throw new Error('Curation evidence changed during reauthorization');
      }
      if ((await manager.getRepository(MemoryCurationWriteEntity).countBy({ batchId })) || (await manager.getRepository(ChronicleEntity).countBy({ batchId })))
        throw new Error('Existing results require reconciliation');
      if ((await this.history.principal()) !== principalId) throw new Error('Curation principal changed');
      const authority = { ...batch.authority, policyVersion: setting.version, capturePolicyVersion: personal.version, deviceId: personal.deviceId };
      delete authority.leaseToken;
      const updated = await manager
        .getRepository(CurationBatchEntity)
        .update(
          { id: batchId, state: 'failed', attempts: 0, errorCode: 'CURATION_POLICY_REAUTHORIZATION_REQUIRED' },
          { authority, state: 'pending', errorCode: null, leaseToken: null, leaseUntil: null },
        );
      if (updated.affected !== 1) throw new Error('Batch changed during reauthorization');
      await manager.query(
        'CREATE TABLE IF NOT EXISTS history_batch_reauthorization (batchId varchar NOT NULL, principalId varchar NOT NULL, previousAuthority text NOT NULL, nextAuthority text NOT NULL, authorizedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP)',
      );
      await manager.query('INSERT INTO history_batch_reauthorization(batchId, principalId, previousAuthority, nextAuthority) VALUES (?, ?, ?, ?)', [
        batchId,
        principalId,
        JSON.stringify(batch.authority),
        JSON.stringify(authority),
      ]);
    });
    return { projectId };
  }

  async retry(batchId: string): Promise<{ projectId?: string; reconciled?: boolean }> {
    const batch = await this.db.getRepository(CurationBatchEntity).findOneBy({ id: batchId });
    if (!batch || batch.authority.principalId !== (await this.history.principal())) throw new Error('Curation batch not found');
    CurationAuthoritySchema.parse(batch.authority);
    if (batch.authority.reassessment) throw new Error('Record reassessment execution is not ready');
    if (!['unknown', 'partial', 'failed'].includes(batch.state)) throw new Error('Only interrupted or failed curation can be retried');
    const projectId = batch.authority.target.type === 'project' ? batch.authority.target.id : undefined;
    const project = projectId ? await this.history.assertProject(projectId, batch.authority.principalId) : undefined;
    const initialSetting = await this.history.setting(projectId);
    const hasHistory = batch.sources.some((source) => source.kind === 'computer-history');
    const initialPersonal = hasHistory ? await this.history.setting() : undefined;
    if (
      initialSetting.version !== batch.authority.policyVersion ||
      (hasHistory && (initialPersonal!.version !== batch.authority.capturePolicyVersion || !initialPersonal!.policy.enabled))
    ) {
      const retired = await retireStaleUnwrittenCuration(this.db, batch, async () => {
        if ((await this.history.principal()) !== batch.authority.principalId) throw new Error('Curation principal changed during reconciliation');
        if (projectId) await this.history.assertProject(projectId, batch.authority.principalId);
      });
      if (retired) return { projectId, reconciled: true };
      throw new Error('Policy changed; this batch cannot be replayed under its old authorization');
    }
    const assertCurrentAuthorization = async () => {
      if ((await this.history.principal()) !== batch.authority.principalId) throw new Error('Curation principal changed during reconciliation');
      if (projectId) {
        const currentProject = await this.history.assertProject(projectId, batch.authority.principalId);
        if (currentProject.localFolderPath !== project?.localFolderPath) throw new Error('Project folder changed during reconciliation');
      }
      const setting = await this.history.setting(projectId);
      const personal = await this.history.setting();
      if (
        setting.version !== batch.authority.policyVersion ||
        (batch.sources.some((source) => source.kind === 'computer-history') &&
          (personal.version !== batch.authority.capturePolicyVersion || !personal.policy.enabled))
      )
        throw new Error('Policy changed; this batch cannot be replayed under its old authorization');
      if (batch.purpose === 'chronicle' && !setting.chroniclesEnabled) throw new Error('Chronicles are disabled');
      for (const reference of batch.sources) {
        const source = await this.db
          .getRepository(HistorySourceEntity)
          .findOneBy({ id: reference.id, principalId: batch.authority.principalId, state: 'available' });
        if (!source || source.hash !== reference.hash) throw new Error('Curation evidence is no longer available');
        if (projectId && source.projectId !== projectId) throw new Error('Curation evidence is not authorized for this project');
        if (projectId && source.kind === 'computer-history') {
          const evidence = await this.history.readSource(source.id);
          if (
            !evidence.content ||
            evidence.source.state !== 'available' ||
            evidence.source.hash !== reference.hash ||
            (await attributeCurrentHistoryProject(evidence.content, personal.rules, (id) => this.history.assertProject(id, batch.authority.principalId)))
              .projectId !== projectId
          )
            throw new Error('Project attribution revoked during reconciliation');
        }
      }
    };
    await assertCurrentAuthorization();
    const writes = await this.db.getRepository(MemoryCurationWriteEntity).find({ where: { batchId } });
    for (const write of writes) {
      if (write.scopeType !== batch.authority.target.type || write.scopeId !== batch.authority.target.id) {
        throw new Error('Curation write scope does not match its authorized batch');
      }
      if (write.status === 'completed' || write.status === 'failed') continue;
      const args = write.request ?? {};
      let operation: string;
      let readArgs: Record<string, unknown>;
      let expected: string;
      if (write.backend === 'operational' && write.operation === 'memory_write_page' && typeof args.path === 'string' && typeof args.body === 'string') {
        operation = 'memory_read_page';
        readArgs = { path: args.path };
        expected = args.body;
      } else if (
        write.backend === 'investigative' &&
        write.operation === 'mempalace_add_drawer' &&
        typeof args.wing === 'string' &&
        typeof args.room === 'string' &&
        typeof args.content === 'string'
      ) {
        operation = 'mempalace_get_drawer';
        readArgs = { drawer_id: mempalaceDrawerId(args.wing, args.room, args.content) };
        expected = args.content;
      } else throw new Error(`Provider reconciliation is required for operation ${write.operation}`);
      await assertCurrentAuthorization();
      const result = await this.gateway
        .callTool({
          backend: write.backend,
          scope: batch.authority.target,
          project,
          access: ['read'],
          name: operation,
          recordId: nativeMemoryRecordId(write) ?? undefined,
          args: readArgs,
          beforeCall: assertCurrentAuthorization,
        })
        .catch(() => {
          throw new Error('Private provider reconciliation failed; the write remains unresolved');
        });
      const decoded = memoryResultObject(result);
      const body = decoded.body ?? decoded.content ?? decoded.document;
      if (typeof body !== 'string' || body !== expected) throw new Error('Provider content does not prove that the interrupted write completed');
      await assertCurrentAuthorization();
      write.status = 'completed';
      write.result = result;
      write.error = null;
      await this.db.getRepository(MemoryCurationWriteEntity).save(write);
    }
    await assertCurrentAuthorization();
    const publications =
      batch.purpose === 'chronicle'
        ? await this.db.getRepository(ChronicleEntity).find({
            where: {
              batchId: batch.id,
              scopeType: batch.authority.target.type,
              scopeId: batch.authority.target.id,
            },
          })
        : [];
    const publishedDays = new Set(publications.map((publication) => publication.localDate));
    const reconciled =
      batch.purpose === 'chronicle' &&
      writes.every((write) => write.status === 'completed') &&
      batch.sources.length > 0 &&
      batch.sources.every((source) => publishedDays.has(source.localDate));
    await runSerializedTransaction(this.db, async (manager) => {
      const result = await manager.getRepository(CurationBatchEntity).update(
        { id: batch.id, state: batch.state },
        {
          state: reconciled ? 'completed' : 'pending',
          leaseToken: null,
          leaseUntil: null,
          errorCode: reconciled ? 'PUBLICATION_RECONCILED_AFTER_INTERRUPTION' : null,
        },
      );
      if (result.affected !== 1) throw new Error('Curation state changed during reconciliation');
    });
    return { projectId, reconciled };
  }
}
