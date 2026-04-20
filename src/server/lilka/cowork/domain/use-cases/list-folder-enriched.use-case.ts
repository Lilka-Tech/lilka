import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { FilesystemContract } from '../contracts/filesystem.contract';
import { ScoutClassifierContract } from '../contracts/scout-classifier.contract';
import { SmartHintService } from '../services/smart-hint.service';
import type { EnrichedFile, EnrichedFolder, FileMeta } from '../types/cowork.types';

const MAX_CLASSIFY_BATCH = 50;

@Injectable()
export class ListFolderEnrichedUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly filesystem: FilesystemContract,
    private readonly scout: ScoutClassifierContract,
    private readonly smartHint: SmartHintService,
  ) {}

  async execute(input: { path: string; classify: boolean }): Promise<EnrichedFolder> {
    this.logger.info(`input=${JSON.stringify(input)}`);
    try {
      const files = await this.filesystem.listDirectory(input.path);
      const enriched = input.classify ? await this.enrichWithClassification(files) : files.map((file) => this.toUnclassified(file));
      const smartHint = this.smartHint.build(enriched);

      this.logger.info(`completed count=${enriched.length}`);
      return { path: input.path, files: enriched, smartHint };
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  private async enrichWithClassification(files: FileMeta[]): Promise<EnrichedFile[]> {
    const classifiable = files.filter((file) => !file.isDirectory).slice(0, MAX_CLASSIFY_BATCH);
    const overflowPaths = new Set(
      files
        .filter((file) => !file.isDirectory)
        .slice(MAX_CLASSIFY_BATCH)
        .map((file) => file.path),
    );

    const classifications = classifiable.length > 0 ? await this.scout.classify(classifiable) : [];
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
}
