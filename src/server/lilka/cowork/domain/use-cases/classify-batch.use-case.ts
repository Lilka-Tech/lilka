import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ScoutClassifierContract } from '../contracts/scout-classifier.contract';
import type { ClassificationResult, FileMeta } from '../types/cowork.types';

@Injectable()
export class ClassifyBatchUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly scout: ScoutClassifierContract,
  ) {}

  async execute(input: { files: FileMeta[] }): Promise<ClassificationResult[]> {
    this.logger.info(`input=${JSON.stringify({ count: input.files.length })}`);
    try {
      const result = await this.scout.classify(input.files);
      this.logger.info(`completed count=${result.length}`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
