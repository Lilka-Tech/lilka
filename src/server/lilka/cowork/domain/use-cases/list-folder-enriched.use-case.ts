import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { GetOrCreateUserProfileUseCase } from '@/server/lilka/user-profile/domain/use-cases/get-or-create-user-profile.use-case';
import { FilesystemContract } from '../contracts/filesystem.contract';
import { ScoutClassifierContract } from '../contracts/scout-classifier.contract';
import type { EnrichedFile, EnrichedFolder, FileMeta } from '../dtos/cowork.dto';
import { ScoutCursorRepository } from '../repositories/scout-cursor.repository';
import { ScoutJobRepository } from '../repositories/scout-job.repository';
import { SmartHintService } from '../services/smart-hint.service';

const MAX_CLASSIFY_BATCH = 50;

@Injectable()
export class ListFolderEnrichedUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly filesystem: FilesystemContract,
    private readonly scout: ScoutClassifierContract,
    private readonly smartHint: SmartHintService,
    private readonly cursorRepo: ScoutCursorRepository,
    private readonly jobRepo: ScoutJobRepository,
    private readonly getOrCreateUserProfile: GetOrCreateUserProfileUseCase,
  ) {}

  async execute(input: { path: string; classify: boolean }): Promise<EnrichedFolder> {
    this.logger.info(`input=${JSON.stringify(input)}`);
    try {
      const profile = await this.getOrCreateUserProfile.execute();
      const [files, cursor] = await Promise.all([this.filesystem.listDirectory(input.path), this.cursorRepo.findByPath(input.path, profile.id)]);
      const cursorTime = cursor?.lastSeenAt ?? null;
      const enriched = input.classify ? await this.enrichWithClassification(input.path, files, profile.id) : files.map((file) => this.toUnclassified(file));
      const withFreshness = enriched.map((file) => this.markFreshness(file, cursorTime));
      const smartHint = this.smartHint.build(withFreshness);

      this.logger.info(`completed count=${withFreshness.length}`);
      return { path: input.path, files: withFreshness, smartHint };
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  private async enrichWithClassification(path: string, files: FileMeta[], userProfileId: string): Promise<EnrichedFile[]> {
    const persisted = await this.jobRepo.findCompletedByPath(path, userProfileId);
    if (persisted?.classificationSnapshot?.length) {
      const byPath = new Map(persisted.classificationSnapshot.map((entry) => [entry.path, entry.classification]));
      return files.map((file) => {
        if (file.isDirectory) return { ...file, classification: null };
        return { ...file, classification: byPath.get(file.path) ?? null };
      });
    }

    const classifiable = files.filter((file) => !file.isDirectory).slice(0, MAX_CLASSIFY_BATCH);
    const overflowPaths = new Set(
      files
        .filter((file) => !file.isDirectory)
        .slice(MAX_CLASSIFY_BATCH)
        .map((file) => file.path),
    );

    const classifications = classifiable.length > 0 ? await this.scout.classify(classifiable) : [];
    if (classifications.length > 0) await this.jobRepo.markCompleted((await this.jobRepo.enqueue(path, userProfileId, 0)).id, classifications);
    const byPath = new Map(classifications.map((entry) => [entry.path, entry.classification]));

    return files.map((file) => {
      if (file.isDirectory) return { ...file, classification: null };
      if (overflowPaths.has(file.path)) return { ...file, classification: null };
      return { ...file, classification: byPath.get(file.path) ?? null };
    });
  }

  private toUnclassified(file: FileMeta): EnrichedFile {
    return { ...file, classification: null };
  }

  /**
   * Flags files whose mtime is newer than the path's Scout cursor. When
   * the folder has never been seen, isNew stays null (no baseline to
   * compare against; flagging everything as new would create noise on
   * first open).
   */
  private markFreshness(file: EnrichedFile, cursorTime: Date | null): EnrichedFile {
    if (!cursorTime || !file.mtime) return { ...file, isNew: null };
    try {
      const mtime = new Date(file.mtime);
      return { ...file, isNew: mtime.getTime() > cursorTime.getTime() };
    } catch {
      return { ...file, isNew: null };
    }
  }
}
