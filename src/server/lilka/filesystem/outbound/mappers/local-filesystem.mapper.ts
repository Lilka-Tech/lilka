import { Stats } from 'node:fs';
import { basename, extname } from 'node:path';
import { Injectable } from '@nestjs/common';
import { FilesystemDirectoryEntryEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-directory-entry.entity';
import { FilesystemEntryEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-entry.entity';
import { FileHashHelper } from '../../../../shared/helpers/file-hash.helper';
import { MimeHelper } from '../../../../shared/helpers/mime.helper';

@Injectable()
export class LocalFilesystemMapper {
  toEntity(path: string, stats: Stats, content?: Buffer | string): FilesystemEntryEntity {
    const entity = new FilesystemEntryEntity();

    this.mapMetadata(entity, path, stats);

    if (content !== undefined) {
      this.mapContent(entity, content);
    }

    return entity;
  }

  /** Lean mapping used by directory listing — no `stat()` metadata, see entity docs. */
  toDirectoryEntry(path: string, isDirectory: boolean): FilesystemDirectoryEntryEntity {
    const entity = new FilesystemDirectoryEntryEntity();
    entity.path = path;
    entity.name = basename(path);
    entity.isDirectory = isDirectory;
    return entity;
  }

  private mapMetadata(entity: FilesystemEntryEntity, path: string, stats: Stats): void {
    const extension = extname(path).toLowerCase();

    entity.path = path;
    entity.name = basename(path);
    entity.extension = extension;
    entity.size = stats.size;
    entity.mode = stats.mode;
    entity.uid = stats.uid;
    entity.gid = stats.gid;

    entity.isDirectory = stats.isDirectory();
    entity.isFile = stats.isFile();
    entity.isSymbolicLink = stats.isSymbolicLink();

    const atime = stats.atime.toISOString();
    const mtime = stats.mtime.toISOString();
    const ctime = stats.ctime.toISOString();
    const birthtime = stats.birthtime?.toISOString() ?? ctime;

    entity.atime = atime;
    entity.mtime = mtime;
    entity.ctime = ctime;
    entity.birthtime = birthtime;

    entity.accessed = atime;
    entity.modified = mtime;
    entity.created = birthtime;

    entity.mtimeMs = stats.mtimeMs;
    entity.permissions = (stats.mode & 0o777).toString(8);
  }

  private mapContent(entity: FilesystemEntryEntity, content: Buffer | string): void {
    entity.content = content;
    const contentBuffer = Buffer.isBuffer(content) ? content : Buffer.from(content);
    entity.contentHash = FileHashHelper.hash(contentBuffer);

    if (Buffer.isBuffer(content)) {
      entity.base64 = content.toString('base64');
    } else {
      entity.stringContent = content;
    }

    entity.mimeType = MimeHelper.resolve(entity.extension ?? '');
  }
}
