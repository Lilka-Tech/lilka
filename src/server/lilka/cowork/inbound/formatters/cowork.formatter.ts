import { Injectable } from '@nestjs/common';
import type { ClassificationResult, DiffFilesResult, EnrichedFolder, SmartFolder } from '../../domain/types/cowork.types';

@Injectable()
export class CoworkFormatter {
  toListFolderEnrichedResponse(folder: EnrichedFolder) {
    return {
      path: folder.path,
      files: folder.files.map((file) => ({
        path: file.path,
        name: file.name,
        isDirectory: file.isDirectory,
        size: file.size,
        mtime: file.mtime,
        mimeHint: file.mimeHint,
        classification: file.classification ? this.toClassification(file.classification) : null,
      })),
      smartHint: folder.smartHint,
    };
  }

  toClassifyBatchResponse(results: ClassificationResult[]) {
    return {
      classifications: results.map((entry) => ({
        path: entry.path,
        classification: this.toClassification(entry.classification),
      })),
    };
  }

  toDiffFilesResponse(result: DiffFilesResult) {
    return {
      identical: result.identical,
      hashA: result.hashA,
      hashB: result.hashB,
      sizeA: result.sizeA,
      sizeB: result.sizeB,
    };
  }

  toSmartFoldersResponse(folders: SmartFolder[]) {
    return {
      folders: folders.map((folder) => ({
        name: folder.name,
        kind: folder.kind,
        count: folder.count,
        icon: folder.icon,
      })),
    };
  }

  private toClassification(classification: { suggested: string; confidence: number; kind?: string; reason?: string }) {
    return {
      suggested: classification.suggested,
      confidence: classification.confidence,
      kind: classification.kind,
      reason: classification.reason,
    };
  }
}
