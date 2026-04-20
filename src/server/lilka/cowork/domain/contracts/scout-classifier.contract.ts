import type { ClassificationResult, FileMeta } from '../types/cowork.types';

export abstract class ScoutClassifierContract {
  abstract classify(files: FileMeta[]): Promise<ClassificationResult[]>;
}
