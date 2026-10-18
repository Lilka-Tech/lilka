import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import type { ChronicleEntry } from '../chronicle-content';
import { ChronicleEntity } from '../entities/chronicle.entity';
import { CurationBatchEntity } from '../entities/curation-batch.entity';
import { HistorySourceEntity } from '../entities/history-source.entity';
import { CurationAuthoritySchema, type HistoryPolicy, HistoryPolicySchema, type HistorySourceReference, sameCurationAuthority } from '../history.types';
import { ChroniclePublicationService } from './chronicle-publication.service';
import { curationPromptVersion } from './curation-prompt-version';
import { CurationReadBudgetExceeded, reserveCurationRead } from './curation-read-budget';
import { type CapturedHistory, HistoryService } from './history.service';
import { attributeCurrentHistoryProject } from './history-folder-attribution';
import { HistoryReassessmentService } from './history-reassessment.service';

@Injectable()
export class CurationSourceAccessService {
  /** Sticky for this attempt: a model's successful final answer cannot erase missing coverage. */
  async recordProviderReadFailure(taskId?: string | null) {
    const { batch } = await this.authorize(taskId);
    await this.db
      .getRepository(CurationBatchEntity)
      .update({ id: batch.id, state: 'running', leaseToken: batch.leaseToken! }, { errorCode: 'CURATION_PROVIDER_READ_FAILED' });
  }

  private async reserveRead(taskId: string, batch: CurationBatchEntity, policy: HistoryPolicy, text: number, images: number) {
    try {
      await reserveCurationRead(this.db, taskId, text, images, {
        calls: policy.maxReadCalls,
        textCharacters: policy.maxReadTextCharacters,
        imageBytes: policy.maxReadImageBytes,
      });
    } catch (error) {
      if (error instanceof CurationReadBudgetExceeded) {
        await this.db
          .getRepository(CurationBatchEntity)
          .update({ id: batch.id, state: 'running', leaseToken: batch.leaseToken! }, { errorCode: 'CURATION_READ_BUDGET_EXHAUSTED' });
      }
      throw error;
    }
  }
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly history: HistoryService,
    private readonly publication: ChroniclePublicationService,
    private readonly reassessment?: HistoryReassessmentService,
  ) {}

  async authorize(taskId?: string | null) {
    if (!taskId) throw new Error('Curation requires an active task');
    const task = await this.db.getRepository(TaskEntity).findOneBy({ id: taskId });
    if (!task || task.status !== 'running') throw new Error('Curation requires an active running task');
    const authority = CurationAuthoritySchema.parse(task.triggerExecution?.curation);
    if (authority.reassessment) throw new Error('Record reassessment execution is not ready');
    if (authority.principalId !== (await this.history.principal())) throw new Error('Curation account changed');
    const setting = await this.history.setting(authority.target.type === 'project' ? authority.target.id : undefined);
    if (setting.version !== authority.policyVersion) throw new Error('Curation policy changed');
    const batch = await this.db.getRepository(CurationBatchEntity).findOneBy({ id: authority.batchId });
    if (
      !batch ||
      !authority.leaseToken ||
      authority.leaseToken !== batch.leaseToken ||
      batch.state !== 'running' ||
      !batch.leaseUntil ||
      batch.leaseUntil <= new Date() ||
      !sameCurationAuthority(batch.authority, authority)
    )
      throw new Error('Curation batch is not authorized or its lease expired');
    if (batch.purpose === 'chronicle' && !setting.chroniclesEnabled) throw new Error('Chronicles disabled');
    if (batch.sources.some((source) => source.kind === 'computer-history')) {
      const personal = await this.history.setting();
      if (!personal.policy.enabled) throw new Error('Computer History disabled');
      if (personal.version !== authority.capturePolicyVersion) throw new Error('Capture policy changed');
    }
    return { task: task!, authority, batch, policy: HistoryPolicySchema.parse(setting.policy) };
  }

  async read(taskId: string | undefined | null, offset = 0, textOffset = 0) {
    if (taskId) {
      const task = await this.db.getRepository(TaskEntity).findOneBy({ id: taskId });
      if (task?.triggerExecution?.curation?.reassessment) return this.readReassessment(taskId, offset, textOffset);
    }
    return this.readPage(taskId, offset, textOffset, () => this.authorize(taskId));
  }

  async readReassessment(taskId: string | undefined | null, offset = 0, textOffset = 0) {
    if (!taskId || !this.reassessment) throw new Error('Reassessment requires an active task');
    return this.readPage(taskId, offset, textOffset, () => this.reassessment!.authorizeTask(taskId));
  }

  private async readPage(
    taskId: string | undefined | null,
    offset: number,
    textOffset: number,
    authorize: () => ReturnType<CurationSourceAccessService['authorize']>,
  ) {
    const { batch, authority, policy } = await authorize();
    if (!Number.isInteger(offset) || offset < 0 || offset > batch.sources.length) throw new Error('Invalid source offset');
    if (!Number.isInteger(textOffset) || textOffset < 0 || textOffset > 100_000) throw new Error('Invalid text offset');
    const page = batch.sources.slice(offset, offset + 1);
    let nextTextOffset: number | null = null;
    const evidence: Array<{
      reference: HistorySourceReference;
      state: string;
      content: CapturedHistory | null;
      screenshot: CapturedHistory['screenshot'] | null;
      coverage: { textOffset: number; totalTextCharacters: number; screenshot: string };
    }> = [];
    for (const reference of page) {
      const source = await this.db.getRepository(HistorySourceEntity).findOneBy({ id: reference.id, principalId: authority.principalId });
      if (!source || source.hash !== reference.hash || (authority.target.type === 'project' && source.projectId !== authority.target.id))
        throw new Error('Source authorization changed');
      const result = await this.history.readSource(reference.id);
      if (source.kind === 'computer-history' && authority.target.type === 'project' && result.content) {
        const personal = await this.history.setting();
        if (
          (await attributeCurrentHistoryProject(result.content, personal.rules, (id) => this.history.assertProject(id, authority.principalId))).projectId !==
          authority.target.id
        )
          throw new Error('Project attribution revoked');
      }
      const text = result.content?.text ?? '';
      if (textOffset > text.length) throw new Error('Text offset exceeds source length');
      nextTextOffset = textOffset + 16_000 < text.length ? textOffset + 16_000 : null;
      // One image at most, sent only on the first text page. Oversized images stay
      // private and are reported as omitted, never as successfully observed.
      const screenshot = textOffset === 0 && result.screenshot && result.screenshot.data.length <= 2 * 1024 * 1024 ? result.screenshot : null;
      evidence.push({
        reference,
        state: source.state,
        content: result.content ? { ...result.content, text: text.slice(textOffset, textOffset + 16_000), screenshot: undefined } : null,
        screenshot,
        coverage: {
          textOffset,
          totalTextCharacters: text.length,
          screenshot: screenshot ? 'included' : result.screenshot ? (textOffset ? 'first-page-only' : 'omitted-size-budget') : 'unavailable',
        },
      });
    }
    await authorize();
    await this.reserveRead(
      taskId!,
      batch,
      policy,
      JSON.stringify(evidence.map(({ screenshot, ...item }) => item)).length,
      evidence.reduce((total, item) => total + (item.screenshot ? Buffer.byteLength(item.screenshot.data, 'base64') : 0), 0),
    );
    await authorize();
    if (authority.target.type === 'project') {
      const personal = await this.history.setting();
      for (const item of evidence) {
        if (
          item.reference.kind === 'computer-history' &&
          item.content &&
          (await attributeCurrentHistoryProject(item.content, personal.rules, (id) => this.history.assertProject(id, authority.principalId))).projectId !==
            authority.target.id
        )
          throw new Error('Project attribution revoked before evidence delivery');
      }
      await authorize();
    }
    return {
      target: authority.target,
      evidence,
      nextTextOffset,
      nextOffset: nextTextOffset !== null ? offset : offset + page.length < batch.sources.length ? offset + page.length : null,
    };
  }

  async readPreviousChronicle(taskId: string | undefined | null, localDate: string, offset = 0) {
    const { authority, batch, policy } = await this.authorize(taskId);
    if (batch.purpose !== 'chronicle' || !batch.sources.some((source) => source.localDate === localDate))
      throw new Error('Chronicle day is outside the authorized batch');
    if (!Number.isInteger(offset) || offset < 0 || offset > 1_000_000) throw new Error('Invalid Chronicle text offset');
    const previous = await this.db.getRepository(ChronicleEntity).findOne({
      where: {
        scopeType: authority.target.type,
        scopeId: authority.target.id,
        localDate,
      },
      order: { revision: 'DESC' },
    });
    await this.authorize(taskId);
    if (!previous) {
      if (offset !== 0) throw new Error('Chronicle offset exceeds summary length');
      await this.reserveRead(taskId!, batch, policy, 0, 0);
      await this.authorize(taskId);
      return { revision: 0, localDate, summary: '', nextOffset: null };
    }
    const content = previous.entries ? JSON.stringify({ summary: previous.summary, entries: previous.entries }) : previous.summary;
    if (offset > content.length) throw new Error('Chronicle offset exceeds summary length');
    await this.reserveRead(taskId!, batch, policy, content.slice(offset, offset + 16_000).length, 0);
    const current = await this.db.getRepository(ChronicleEntity).findOne({
      where: {
        id: previous.id,
        scopeType: authority.target.type,
        scopeId: authority.target.id,
      },
    });
    if (
      !current ||
      current.revision !== previous.revision ||
      current.summary !== previous.summary ||
      JSON.stringify(current.entries) !== JSON.stringify(previous.entries) ||
      JSON.stringify(current.sources) !== JSON.stringify(previous.sources)
    )
      throw new Error('Previous Chronicle changed during read');
    await this.authorize(taskId);
    return {
      revision: previous.revision,
      localDate,
      summary: content.slice(offset, offset + 16_000),
      nextOffset: offset + 16_000 < content.length ? offset + 16_000 : null,
    };
  }

  async publish(
    taskId: string | undefined | null,
    input: { localDate: string; summary: string; sourceIds: string[]; baseRevision?: number; entries?: ChronicleEntry[] },
  ) {
    // Share the cancellation writer queue: cancellation ordered before this
    // operation must revoke publication, including while evidence is resolved.
    return serializeDataSourceWrite(this.db, async () => {
      const { task, authority, batch } = await this.authorize(taskId);
      await this.assertEvidence(taskId, input.sourceIds);
      return this.publication.publish({
        ...input,
        batchId: batch.id,
        leaseToken: batch.leaseToken!,
        principalId: authority.principalId,
        taskId: task.id,
        agencyVersion: task.agencyVersionId ?? 'seed-v1',
        promptVersion: curationPromptVersion(task.input),
      });
    });
  }

  async assertEvidence(taskId: string | undefined | null, sourceIds: string[]): Promise<void> {
    const { authority, batch } = await this.authorize(taskId);
    if (!sourceIds.length || sourceIds.length > 1000) throw new Error('Curation requires evidence source IDs');
    for (const id of sourceIds) {
      const reference = batch.sources.find((source) => source.id === id);
      if (!reference) throw new Error('Chronicle evidence is outside the batch');
      const result = await this.history.readSource(id);
      if (result.source.state !== 'available' || result.source.hash !== reference.hash) throw new Error('Chronicle evidence expired or was removed');
      if (authority.target.type === 'project') {
        if (result.source.projectId !== authority.target.id) throw new Error('Chronicle evidence belongs to another project');
        if (
          result.source.kind === 'computer-history' &&
          result.content &&
          (
            await attributeCurrentHistoryProject(result.content, (await this.history.setting()).rules, (id) =>
              this.history.assertProject(id, authority.principalId),
            )
          ).projectId !== authority.target.id
        )
          throw new Error('Project attribution revoked');
      }
    }
  }
}
