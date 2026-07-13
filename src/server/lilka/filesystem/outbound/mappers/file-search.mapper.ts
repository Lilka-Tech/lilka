import { Injectable } from '@nestjs/common';
import { FilesystemEntryEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-entry.entity';

@Injectable()
export class FileSearchMapper {
  toSearchResults(stdout: string): FilesystemEntryEntity[] {
    const results: FilesystemEntryEntity[] = [];
    const lineRegex = /^(.+?):(\d+):(.*)$/;

    for (const line of stdout.split('\n')) {
      if (!line.trim()) continue;

      const match = lineRegex.exec(line);
      if (!match) continue;

      const lineNumber = Number.parseInt(match[2], 10);
      if (Number.isNaN(lineNumber)) continue;

      const entity = new FilesystemEntryEntity();
      entity.path = match[1];
      entity.filePath = match[1];
      entity.isDirectory = false;
      entity.size = 0;
      entity.line = lineNumber;
      entity.content = match[3].trim();
      results.push(entity);
    }

    return results;
  }
}
