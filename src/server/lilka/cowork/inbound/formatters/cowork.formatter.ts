import { Injectable } from '@nestjs/common';
import type { DiffFilesResult, EnrichedFolder } from '../../domain/dtos/cowork.dto';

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
}
