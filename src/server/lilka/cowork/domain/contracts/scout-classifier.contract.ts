import type { ClassificationResult, FileMeta } from '../dtos/cowork.dto';

export abstract class ScoutClassifierContract {
  abstract classify(files: FileMeta[]): Promise<ClassificationResult[]>;
}
