import { Injectable } from '@nestjs/common';
import { FilesystemSnapshotEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-snapshot.entity';

@Injectable()
export class FileSearchMapper {
  toSearchResults(stdout: string): FilesystemSnapshotEntity[] {
    const results: FilesystemSnapshotEntity[] = [];
    const lineRegex = /^(.+?):(\d+):(.*)$/;

    for (const line of stdout.split('\n')) {
      if (!line.trim()) continue;

      const match = lineRegex.exec(line);
      if (!match) continue;

      const lineNumber = Number.parseInt(match[2], 10);
      if (Number.isNaN(lineNumber)) continue;

      const entity = new FilesystemSnapshotEntity();
      entity.filePath = match[1];
      entity.line = lineNumber;
      entity.content = match[3].trim();
      results.push(entity);
    }

    return results;
  }
}
